"use strict";

globalThis.StromVerlauf = (() => {
  const model = StromModell;
  const units = new Intl.NumberFormat("de-DE", { maximumFractionDigits: 3 });
  const approximateUnits = new Intl.NumberFormat("de-DE", { maximumFractionDigits: 0 });
  const tickMonth = new Intl.DateTimeFormat("de-DE", { month: "short", timeZone: "UTC" });
  const tickDay = new Intl.DateTimeFormat("de-DE", { day: "numeric", month: "short", timeZone: "UTC" });
  const pointDate = new Intl.DateTimeFormat("de-DE", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
  const tones = { measured: "Gemessen", estimated: "Geschätzt", forecast: "Prognose" };
  const inset = 7;

  function dateAt(day) {
    return new Date(model.iso(day) + "T00:00:00Z");
  }

  function chartScale(peak) {
    if (peak <= 0) return 1;
    const order = 10 ** Math.floor(Math.log10(peak));
    return Math.ceil(peak / order * 2) / 2 * order;
  }

  function makeSeries(period, report) {
    const start = model.dayOf(period.start);
    const end = model.dayOf(period.end) + 1;
    const points = report.used === null ? [] : report.observations.map(reading => ({
      day: reading.day,
      amount: (reading.value - report.first.value) / 1000,
      kind: report.first.estimated || reading.estimated ? "estimated" : "measured",
    }));
    const last = points.at(-1);
    const projection = last && last.day < end && report.hasOpening && report.forecast !== null && !report.covered
      ? { day: end, amount: report.forecast, kind: "forecast" }
      : null;
    const maximum = chartScale(Math.max(last?.amount ?? 0, projection?.amount ?? 0, period.target / 1000));
    return { start, end, points, last, projection, maximum };
  }

  function valueAt(series, day) {
    const { points, last, projection } = series;
    if (!last || day < points[0].day) return null;
    if (day > last.day) {
      if (!projection) return null;
      const share = (day - last.day) / (projection.day - last.day);
      return { amount: last.amount + share * (projection.amount - last.amount), kind: "forecast" };
    }

    const index = points.findIndex(point => point.day >= day);
    const after = points[index];
    if (after.day === day) return after;

    const before = points[index - 1];
    const share = (day - before.day) / (after.day - before.day);
    return { amount: before.amount + share * (after.amount - before.amount), kind: "estimated" };
  }

  function mount(root) {
    const plot = root.querySelector(".annual-plot");
    const canvas = root.querySelector("canvas");
    const slider = root.querySelector("input");
    const axis = root.querySelector(".annual-dates");
    const readout = root.querySelector("[data-point]");
    const pointValue = readout.querySelector("[data-point-value]");
    const pointLabel = readout.querySelector("[data-point-date]");
    const legend = root.querySelector(".annual-key");
    const summary = root.querySelector("#annual-summary");
    let series;
    let cursor = null;

    function draw() {
      if (!series) return;
      const { width, height } = canvas.getBoundingClientRect();
      if (!width || !height) return;
      const ratio = Math.min(window.devicePixelRatio || 1, 3);
      const pixelWidth = Math.round(width * ratio);
      const pixelHeight = Math.round(height * ratio);
      if (canvas.width !== pixelWidth) canvas.width = pixelWidth;
      if (canvas.height !== pixelHeight) canvas.height = pixelHeight;
      const context = canvas.getContext("2d");
      if (!context) return;
      context.setTransform(pixelWidth / width, 0, 0, pixelHeight / height, 0, 0);
      context.clearRect(0, 0, width, height);

      const colors = getComputedStyle(root);
      const grid = colors.getPropertyValue("--line").trim();
      const tint = colors.getPropertyValue("--chart-fill").trim();
      const actual = colors.getPropertyValue("--chart-actual").trim();
      const estimated = colors.getPropertyValue("--chart-estimated").trim();
      const forecast = colors.getPropertyValue("--chart-forecast").trim();
      const paper = colors.getPropertyValue("--paper").trim();
      const x = day => inset + (day - series.start) / (series.end - series.start) * (width - 2 * inset);
      const y = amount => height - inset - amount / series.maximum * (height - 2 * inset);

      function segment(left, right, color, dash = [], thickness = 1) {
        context.beginPath();
        context.lineWidth = thickness;
        context.strokeStyle = color;
        context.setLineDash(dash);
        context.moveTo(x(left.day), y(left.amount));
        context.lineTo(x(right.day), y(right.amount));
        context.stroke();
        context.setLineDash([]);
      }

      for (const amount of [0, series.maximum / 2, series.maximum]) {
        segment({ day: series.start, amount }, { day: series.end, amount }, grid);
      }
      const { points, last, projection } = series;
      if (!last) return;

      context.beginPath();
      context.moveTo(x(points[0].day), y(0));
      for (const point of points) context.lineTo(x(point.day), y(point.amount));
      context.lineTo(x(last.day), y(0));
      context.closePath();
      const area = context.createLinearGradient(0, inset, 0, height - inset);
      area.addColorStop(0, tint);
      area.addColorStop(1, "transparent");
      context.fillStyle = area;
      context.fill();

      context.lineCap = "round";
      for (let index = 1; index < points.length; index++) {
        const from = points[index - 1];
        const to = points[index];
        const boundaryEstimate = from.kind === "estimated" || to.kind === "estimated";
        segment(from, to, boundaryEstimate ? estimated : actual, boundaryEstimate ? [1, 4] : [], 2.5);
      }
      if (projection) segment(last, projection, forecast, [5, 5], 2);

      const current = cursor === null ? last : valueAt(series, cursor);
      const day = cursor ?? last.day;
      if (cursor !== null) {
        segment({ day, amount: 0 }, { day, amount: series.maximum }, forecast, [2, 4]);
      }
      if (!current) return;
      context.beginPath();
      context.arc(x(day), y(current.amount), cursor === null ? 3.75 : 4.5, 0, 2 * Math.PI);
      context.fillStyle = current.kind === "forecast" ? forecast : current.kind === "estimated" ? estimated : actual;
      context.fill();
      context.strokeStyle = paper;
      context.lineWidth = 1.5;
      context.stroke();
    }

    function describePoint(day) {
      const value = valueAt(series, day);
      const date = (day === series.end ? "Bis " : "") + pointDate.format(dateAt(Math.min(day, series.end - 1)));
      const format = value?.kind === "measured" ? units : approximateUnits;
      const text = value ? format.format(value.amount) + " kWh" : "Offen";
      const label = date + (value ? " · " + tones[value.kind] : "");
      return { text, label };
    }

    function select(day) {
      if (!series?.last || cursor === day) return;
      cursor = day;
      readout.hidden = day === null;
      legend.hidden = day !== null;
      if (day !== null) {
        const { text, label } = describePoint(day);
        pointValue.textContent = text;
        pointLabel.textContent = label;
      }
      draw();
    }

    function renderDates() {
      const duration = series.end - series.start;
      const count = duration >= 150 ? 5 : Math.min(3, duration);
      const format = count === 5 ? tickMonth : tickDay;
      const nodes = [];
      for (let index = 0; index < count; index++) {
        const fraction = count === 1 ? 0 : index / (count - 1);
        const endpoint = index === count - 1 && count > 1;
        const day = series.start + Math.round(fraction * (duration - 1));
        const position = endpoint ? 100 : (day - series.start) * 100 / duration;
        const tick = document.createElement("span");
        tick.textContent = format.format(dateAt(day));
        tick.style.left = position + "%";
        nodes.push(tick);
      }
      axis.replaceChildren(...nodes);
    }

    function show(period, report) {
      series = makeSeries(period, report);
      cursor = null;
      readout.hidden = true;
      legend.hidden = false;
      const { points, last, projection, maximum } = series;
      slider.hidden = !last;
      root.querySelector("[data-empty]").hidden = Boolean(last);
      root.querySelector('[data-key="measured"]').hidden = !points.some(point => point.kind === "measured");
      root.querySelector('[data-key="estimated"]').hidden = !points.some(point => point.kind === "estimated");
      root.querySelector('[data-key="forecast"]').hidden = !projection;
      root.querySelector('[data-scale="high"]').textContent = units.format(maximum);
      root.querySelector('[data-scale="mid"]').textContent = units.format(maximum / 2);
      if (last) {
        slider.min = String(series.start);
        slider.max = String(series.end);
        slider.value = String(last.day);
        const { text, label } = describePoint(last.day);
        slider.setAttribute("aria-valuetext", text + ", " + label);
      }
      summary.textContent = last
        ? "Kumulierter Verbrauch im Abrechnungszeitraum. " + units.format(last.amount) + " Kilowattstunden bis zur letzten Auswertung"
          + (report.estimated ? ", zeitanteilig geschätzt." : ".")
          + (projection ? " Zum Ende sind " + approximateUnits.format(projection.amount) + " Kilowattstunden prognostiziert." : "")
        : "Der Verlauf erscheint nach zwei Ablesungen.";
      renderDates();
      draw();
    }

    slider.addEventListener("input", () => {
      const day = Number(slider.value);
      const { text, label } = describePoint(day);
      slider.setAttribute("aria-valuetext", text + ", " + label);
      select(day);
    });
    slider.addEventListener("focus", () => select(Number(slider.value)));
    slider.addEventListener("blur", () => select(null));
    plot.addEventListener("pointermove", event => {
      if (!series?.last || event.pointerType !== "mouse" || event.buttons) return;
      const bounds = plot.getBoundingClientRect();
      const position = Math.max(0, Math.min(1, (event.clientX - bounds.left - inset) / (bounds.width - 2 * inset)));
      select(Math.round(series.start + position * (series.end - series.start)));
    });
    plot.addEventListener("pointerleave", () => select(document.activeElement === slider ? Number(slider.value) : null));
    new ResizeObserver(draw).observe(plot);
    matchMedia("(prefers-color-scheme: dark)").addEventListener("change", draw);
    return { show };
  }

  return Object.freeze({ mount });
})();
