// The "under construction" notice says how long ago the page last changed
// ("Last updated 3 days ago"), counted in calendar days from the date of its
// last commit, which overrides/main.html writes into the page. Without
// JavaScript, the date itself shows ("Last updated on 27 December 2026").
(() => {
  const days = new Intl.RelativeTimeFormat("en-GB", { numeric: "auto" }); // "today", "yesterday"
  const units = new Intl.RelativeTimeFormat("en-GB"); // "2 weeks ago"
  const midnight = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate());

  for (const ago of document.querySelectorAll("[data-fc-ago]")) {
    const time = ago.querySelector("time");
    const then = new Date(time.dateTime);
    if (Number.isNaN(then.getTime())) continue;

    const n = Math.max(0, Math.round((midnight(new Date()) - midnight(then)) / 86400000));
    time.textContent =
      n < 7 ? days.format(-n, "day")
      : n < 31 ? units.format(-Math.floor(n / 7), "week")
      : n < 365 ? units.format(-Math.floor(n / 30.44), "month")
      : units.format(-Math.max(1, Math.floor(n / 365.25)), "year");
    ago.replaceChildren(time);
  }
})();
