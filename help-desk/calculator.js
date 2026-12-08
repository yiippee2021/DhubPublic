// D-HUB Group: Maintenance Arrears Calculator (Society Help Desk tool).
// Everything here runs in the visitor's browser. The only thing sent to our server is the contact
// details in step 1, and only so they can be saved. Figures and statements are never sent.
(function () {
  "use strict";

  // Contact step switch. false: the figures open straight away; no contact details are asked for or sent.
  // true: the contact step comes first (needs php/config.php on the server). Keep in step with
  // DHUB_CONTACT_SAVING_ON in php/calculator-register.php.
  var CONTACT_STEP_ON = false;
  var REGISTER_URL = "/php/calculator-register.php";
  var UNLOCK_KEY = "dhubCalcUnlocked";
  var MAX_RANGES = 3;
  var MAX_MONTHS = 360;
  // Excel preserves 15 significant digits, including the two decimal places for paise.
  var MAX_BALANCE_PAISE = 999999999999999;
  var INTEREST_METHOD = "Simple interest. Each month: unpaid maintenance (opening balance plus that month's maintenance) x annual rate / 12, rounded to the nearest paisa. Interest is added up separately and is never charged on interest.";
  // Rule 106C-12 of the Maharashtra Co-operative Societies Rules, 1961 (Amendment Rules, 2026): at most simple interest of 12% a year.
  var RATE_LIMIT = 12;
  var RATE_NOTICE = "Rule 106C-12 of the Maharashtra Co-operative Societies Rules, 1961 (inserted by the Amendment Rules, 2026) allows interest on defaulted charges only at the rate fixed by the general body, not exceeding simple interest of 12% a year. A higher rate may have applied to earlier periods under the bye-laws then in force. Check the rate and the period before relying on this statement.";
  var RATE_NOTE_SHORT = "Above 12% a year. Rule 106C-12 allows at most simple interest of 12% a year on defaulted charges. For earlier periods, check the bye-laws then in force.";
  var MONTH_NAMES = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  var LIBRARIES = {
    xlsx: "../assets/vendor/xlsx.full.min.js",
    jspdf: "../assets/vendor/jspdf.umd.min.js",
    autotable: "../assets/vendor/jspdf.plugin.autotable.min.js"
  };
  var EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
  var AMOUNT_FORMAT = new Intl.NumberFormat("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

  var pendingStatement = null;   // worked out, waiting for the visitor to accept the disclaimer
  var shownStatement = null;     // the statement currently on the page
  var focusBeforeModal = null;
  var rangeSerial = 0;
  var loadedLibraries = {};

  function $(id) {
    return document.getElementById(id);
  }

  // Builds an element. Text is always set with textContent, so typed names are never read as HTML.
  function el(tag, props, children) {
    var node = document.createElement(tag);
    Object.keys(props || {}).forEach(function (key) {
      if (key === "text") {
        node.textContent = props[key];
      } else if (key === "className") {
        node.className = props[key];
      } else {
        node.setAttribute(key, props[key]);
      }
    });
    (children || []).forEach(function (child) {
      node.appendChild(child);
    });
    return node;
  }

  function setStatus(node, text, kind) {
    node.textContent = text;
    node.className = "form-status" + (kind ? " " + kind : "");
  }

  // Amounts are kept in paise (hundredths of a rupee) as whole numbers, so the arithmetic does not drift.
  function amountToPaise(value) {
    if (value === "" || value === null) {
      return null;
    }
    var n = Number(value);
    if (!isFinite(n) || n < 0 || n > 1000000000) {
      return null;
    }
    return Math.round(n * 100);
  }

  function formatAmount(paise) {
    return AMOUNT_FORMAT.format(paise / 100);
  }

  function parseRate(value) {
    if (value === "" || value === null) {
      return null;
    }
    var n = Number(value);
    return isFinite(n) && n >= 0 && n <= 100 ? Math.round(n * 100) / 100 : null;
  }

  // Months are counted as whole numbers (year x 12 + month), so ranges can be compared and summed.
  function monthIndex(value) {
    var match = /^(\d{4})-(\d{2})$/.exec(value || "");
    if (!match) {
      return null;
    }
    var month = Number(match[2]);
    if (month < 1 || month > 12) {
      return null;
    }
    return Number(match[1]) * 12 + (month - 1);
  }

  function monthValue(index) {
    var month = (index % 12) + 1;
    return Math.floor(index / 12) + "-" + (month < 10 ? "0" : "") + month;
  }

  function monthLabel(index) {
    return MONTH_NAMES[index % 12] + " " + Math.floor(index / 12);
  }

  function normaliseMobile(text) {
    if (!text) {
      return null;
    }
    if (!/^[0-9+()\s-]+$/.test(text)) {
      return false;
    }
    var digits = text.replace(/\D/g, "");
    if (digits.length === 12 && digits.indexOf("91") === 0) {
      digits = digits.slice(2);
    } else if (digits.length === 11 && digits.charAt(0) === "0") {
      digits = digits.slice(1);
    }
    return /^[6-9][0-9]{9}$/.test(digits) ? digits : false;
  }

  // Loads a vendored library once, when it is first needed (so the page stays light).
  function loadLibrary(src) {
    if (!loadedLibraries[src]) {
      loadedLibraries[src] = new Promise(function (resolve, reject) {
        var script = document.createElement("script");
        script.src = src;
        script.onload = function () {
          resolve();
        };
        script.onerror = function () {
          delete loadedLibraries[src];
          reject(new Error("Could not load " + src));
        };
        document.head.appendChild(script);
      });
    }
    return loadedLibraries[src];
  }

  // ---------- Step 1: contact details ----------

  function isUnlocked() {
    try {
      return window.sessionStorage.getItem(UNLOCK_KEY) === "1";
    } catch (e) {
      return false;
    }
  }

  function showCalculator(moveFocus) {
    $("gate").hidden = true;
    $("calculator").hidden = false;
    if (moveFocus) {
      $("calc-title").focus();
    }
  }

  function unlock() {
    try {
      window.sessionStorage.setItem(UNLOCK_KEY, "1");
    } catch (e) {
      // Storage is blocked: step 1 will simply show again on the next visit.
    }
    showCalculator(true);
  }

  function onGateSubmit(event) {
    event.preventDefault();
    var status = $("gate-status");
    var button = $("gate-submit");
    var name = $("gate-name").value.trim();
    var mobileText = $("gate-mobile").value.trim();
    var email = $("gate-email").value.trim().toLowerCase();
    var mobile = normaliseMobile(mobileText);
    var problems = [];

    if (!mobileText && !email) {
      problems.push("Give a mobile number or an e-mail address, or both.");
    }
    if (mobileText && mobile === false) {
      problems.push("Enter a valid 10-digit mobile number, starting with 6, 7, 8 or 9.");
    }
    if (email && !EMAIL_PATTERN.test(email)) {
      problems.push("Enter a valid e-mail address.");
    }
    if (name.length > 120) {
      problems.push("Keep the name under 120 characters.");
    }
    if (problems.length) {
      setStatus(status, problems.join(" "), "error");
      return;
    }

    button.disabled = true;
    setStatus(status, "Saving your details…", "");
    fetch(REGISTER_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: name,
        mobile: mobile || "",
        email: email,
        marketing: $("gate-marketing").checked,
        website: $("gate-website").value
      })
    })
      .then(function (response) {
        return response.json().catch(function () { return {}; }).then(function (data) {
          return { ok: response.ok, data: data };
        });
      })
      .then(function (result) {
        if (result.ok && result.data.success) {
          unlock();
        } else {
          setStatus(status, result.data.message || "Sorry, your details could not be saved. Please try again.", "error");
        }
      })
      .catch(function () {
        setStatus(status, "Sorry, we could not reach the server. Please try again.", "error");
      })
      .then(function () {
        button.disabled = false;
      });
  }

  // ---------- Step 2: the figures ----------

  function rangeCards() {
    return Array.prototype.slice.call(document.querySelectorAll("#range-list .range-card"));
  }

  function renumberRanges() {
    var cards = rangeCards();
    cards.forEach(function (card, i) {
      card.querySelector(".range-title").textContent = "Range " + (i + 1);
      card.querySelector(".range-remove").hidden = i === 0;
    });
    $("add-range").disabled = cards.length >= MAX_RANGES;
  }

  function addRange(fromValue) {
    rangeSerial += 1;
    var n = rangeSerial;
    var fromId = "range-from-" + n;
    var toId = "range-to-" + n;
    var rateId = "range-rate-" + n;

    var from = el("input", { type: "month", id: fromId, className: "range-from", required: "required" });
    from.value = fromValue || "";
    var to = el("input", { type: "month", id: toId, className: "range-to", required: "required" });
    var rate = el("input", {
      type: "number", id: rateId, className: "range-rate", min: "0", max: "100",
      step: "0.01", inputmode: "decimal", required: "required"
    });

    var row = el("div", { className: "form-row-3" }, [
      el("div", { className: "form-group" }, [el("label", { "for": fromId, text: "From (month)" }), from]),
      el("div", { className: "form-group" }, [el("label", { "for": toId, text: "To (month)" }), to]),
      el("div", { className: "form-group" }, [el("label", { "for": rateId, text: "Rate of interest (% a year)" }), rate])
    ]);
    var card = el("div", { className: "range-card" }, [
      el("h3", { className: "range-title", text: "Range" }),
      row,
      el("p", { className: "calc-hint range-rate-note", role: "status", hidden: "hidden", text: RATE_NOTE_SHORT }),
      el("button", { type: "button", className: "btn-link range-remove", text: "Remove this range" })
    ]);
    $("range-list").appendChild(card);
    return card;
  }

  function onAddRange() {
    var cards = rangeCards();
    var last = cards[cards.length - 1];
    var lastTo = last ? monthIndex(last.querySelector(".range-to").value) : null;
    var card = addRange(lastTo === null ? "" : monthValue(lastTo + 1));
    renumberRanges();
    card.querySelector(".range-to").focus();
  }

  function onRangeListInput(event) {
    if (!event.target.classList.contains("range-rate")) {
      return;
    }
    var card = event.target.closest(".range-card");
    var rate = parseRate(event.target.value);
    card.querySelector(".range-rate-note").hidden = !(rate !== null && rate > RATE_LIMIT);
  }

  function onRangeListClick(event) {
    if (!event.target.classList.contains("range-remove")) {
      return;
    }
    var card = event.target.closest(".range-card");
    if (card) {
      card.parentNode.removeChild(card);
      renumberRanges();
    }
  }

  // Reads and checks every field. Returns the figures plus a list of problems in plain words.
  function readForm() {
    var errors = [];
    var member = $("member-name").value.trim();
    var room = $("room-number").value.trim();
    if (!member) {
      errors.push("Enter the member's name.");
    }
    if (!room) {
      errors.push("Enter the room or flat number.");
    }
    var pending = amountToPaise($("pending").value);
    if (pending === null) {
      errors.push("Enter the pending maintenance as a number (0 if nothing is pending).");
    }
    var monthly = amountToPaise($("monthly").value);
    if (monthly === null) {
      errors.push("Enter the monthly maintenance as a number (0 if there is none).");
    }

    var ranges = [];
    var previousTo = null;
    rangeCards().forEach(function (card, i) {
      var label = "Range " + (i + 1);
      var from = monthIndex(card.querySelector(".range-from").value);
      var to = monthIndex(card.querySelector(".range-to").value);
      var rate = parseRate(card.querySelector(".range-rate").value);
      var problem = null;
      if (from === null || to === null) {
        problem = label + ": choose both the from and to months.";
      } else if (to < from) {
        problem = label + ": the 'to' month cannot be earlier than the 'from' month.";
      } else if (rate === null) {
        problem = label + ": enter a rate of interest between 0 and 100.";
      } else if (previousTo !== null && from !== previousTo + 1) {
        problem = label + " must start in the month after Range " + i + " ends.";
      }
      if (problem) {
        errors.push(problem);
        previousTo = null;
        return;
      }
      ranges.push({ from: from, to: to, rate: rate });
      previousTo = to;
    });

    if (!ranges.length && !errors.length) {
      errors.push("Add at least one interest range.");
    }
    if (ranges.length) {
      var months = ranges[ranges.length - 1].to - ranges[0].from + 1;
      if (months > MAX_MONTHS) {
        errors.push("The statement can cover at most " + MAX_MONTHS + " months. Shorten the ranges.");
      }
    }
    return { errors: errors, member: member, room: room, pending: pending, monthly: monthly, ranges: ranges };
  }

  // Simple interest. Each month the unpaid maintenance (opening balance plus that month's maintenance) is the
  // principal, and interest = principal x rate / 12. Interest is added up separately and is never charged on interest.
  function buildStatement(input) {
    var rows = [];
    var principal = input.pending;
    var interestSoFar = 0;
    for (var r = 0; r < input.ranges.length; r++) {
      var range = input.ranges[r];
      // Rate in hundredths of a per cent. Interest in paise = principal x rate100 / 120000, rounded half up.
      var rate100 = Math.round(range.rate * 100);
      for (var m = range.from; m <= range.to; m++) {
        principal += input.monthly;
        // Split the division so the intermediate product stays within the safe integer range.
        var whole = Math.floor(principal / 120000);
        var remainder = principal % 120000;
        var interest = whole * rate100 + Math.floor((remainder * rate100 + 60000) / 120000);
        interestSoFar += interest;
        var total = principal + interestSoFar;
        if (total > MAX_BALANCE_PAISE) {
          return null;
        }
        rows.push({
          no: rows.length + 1,
          month: monthLabel(m),
          range: r + 1,
          rate: range.rate,
          maintenance: input.monthly,
          principal: principal,
          interest: interest,
          interestSoFar: interestSoFar,
          total: total
        });
      }
    }
    var final = rows.length ? rows[rows.length - 1].total : input.pending;
    return {
      member: input.member,
      room: input.room,
      pending: input.pending,
      monthly: input.monthly,
      ranges: input.ranges,
      rows: rows,
      totals: { maintenance: rows.length * input.monthly, interest: interestSoFar },
      principal: principal,
      interestTotal: interestSoFar,
      final: final,
      highRate: input.ranges.some(function (range) { return range.rate > RATE_LIMIT; }),
      generated: new Intl.DateTimeFormat("en-IN", {
        timeZone: "Asia/Kolkata", dateStyle: "medium", timeStyle: "short"
      }).format(new Date()) + " IST"
    };
  }

  function renderStatement(stmt) {
    shownStatement = stmt;

    var summary = $("statement-summary");
    summary.textContent = "";
    [
      ["Member", stmt.member],
      ["Room or flat number", stmt.room],
      ["Unpaid maintenance at the start (opening balance)", "₹ " + formatAmount(stmt.pending)],
      ["Monthly maintenance", "₹ " + formatAmount(stmt.monthly)],
      ["Total unpaid maintenance at the end", "₹ " + formatAmount(stmt.principal)],
      ["Total simple interest", "₹ " + formatAmount(stmt.interestTotal)],
      ["Total due at the end of the period", "₹ " + formatAmount(stmt.final)],
      ["Generated", stmt.generated]
    ].forEach(function (item) {
      summary.appendChild(el("div", { className: "summary-item" }, [
        el("dt", { text: item[0] }),
        el("dd", { text: item[1] })
      ]));
    });

    var notice = $("rate-notice");
    notice.textContent = stmt.highRate ? RATE_NOTICE : "";
    notice.hidden = !stmt.highRate;

    var rangesBody = $("ranges-table").querySelector("tbody");
    rangesBody.textContent = "";
    stmt.ranges.forEach(function (range, i) {
      rangesBody.appendChild(el("tr", {}, [
        el("td", { text: "Range " + (i + 1) }),
        el("td", { text: monthLabel(range.from) }),
        el("td", { text: monthLabel(range.to) }),
        el("td", { className: "num", text: String(range.to - range.from + 1) }),
        el("td", { className: "num", text: String(range.rate) })
      ]));
    });

    var body = $("statement").querySelector("tbody");
    body.textContent = "";
    stmt.rows.forEach(function (row) {
      body.appendChild(el("tr", {}, [
        el("td", { text: String(row.no) }),
        el("td", { text: row.month }),
        el("td", { className: "num", text: String(row.rate) }),
        el("td", { className: "num", text: formatAmount(row.maintenance) }),
        el("td", { className: "num", text: formatAmount(row.principal) }),
        el("td", { className: "num", text: formatAmount(row.interest) }),
        el("td", { className: "num", text: formatAmount(row.interestSoFar) }),
        el("td", { className: "num", text: formatAmount(row.total) })
      ]));
    });

    var foot = $("statement").querySelector("tfoot");
    foot.textContent = "";
    foot.appendChild(el("tr", {}, [
      el("td", { colspan: "3", text: "Totals for the period" }),
      el("td", { className: "num", text: formatAmount(stmt.totals.maintenance) }),
      el("td", { className: "num", text: "" }),
      el("td", { className: "num", text: formatAmount(stmt.totals.interest) }),
      el("td", { className: "num", text: "" }),
      el("td", { className: "num", text: "" })
    ]));
    foot.appendChild(el("tr", {}, [
      el("td", { colspan: "7", text: "Total due at the end of the selected period (unpaid maintenance + simple interest)" }),
      el("td", { className: "num", text: formatAmount(stmt.final) })
    ]));
  }

  // ---------- Disclaimer ----------

  function openDisclaimer() {
    focusBeforeModal = document.activeElement;
    $("disclaimer").hidden = false;
    $("disclaimer-accept").focus();
  }

  function hideDisclaimer() {
    $("disclaimer").hidden = true;
  }

  function closeDisclaimer() {
    hideDisclaimer();
    if (focusBeforeModal && focusBeforeModal.focus) {
      focusBeforeModal.focus();
    }
  }

  function trapFocus(event) {
    if (event.key === "Escape") {
      event.preventDefault();
      closeDisclaimer();
      return;
    }
    if (event.key !== "Tab") {
      return;
    }
    var buttons = Array.prototype.slice.call($("disclaimer").querySelectorAll("button"));
    var first = buttons[0];
    var last = buttons[buttons.length - 1];
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  }

  function onCalculate(event) {
    event.preventDefault();
    var input = readForm();
    var box = $("calc-errors");
    if (!input.errors.length) {
      pendingStatement = buildStatement(input);
      if (!pendingStatement) {
        input.errors.push("The balance exceeds the statement limit of ₹ " + formatAmount(MAX_BALANCE_PAISE) +
          ". Check the amounts and interest rates, or shorten the period.");
      }
    }
    if (input.errors.length) {
      box.textContent = "";
      box.appendChild(el("p", { text: "Please fix these before we calculate:" }));
      var list = el("ul");
      input.errors.forEach(function (message) {
        list.appendChild(el("li", { text: message }));
      });
      box.appendChild(list);
      box.hidden = false;
      box.focus();
      return;
    }
    box.hidden = true;
    openDisclaimer();
  }

  function onAcceptDisclaimer() {
    hideDisclaimer();
    if (!pendingStatement) {
      return;
    }
    renderStatement(pendingStatement);
    pendingStatement = null;
    $("calculator").hidden = true;
    $("results").hidden = false;
    setStatus($("export-status"), "", "");
    $("results-title").focus();
  }

  function clearStatement() {
    $("statement-summary").textContent = "";
    $("rate-notice").textContent = "";
    $("rate-notice").hidden = true;
    $("ranges-table").querySelector("tbody").textContent = "";
    $("statement").querySelector("tbody").textContent = "";
    $("statement").querySelector("tfoot").textContent = "";
  }

  function returnToForm() {
    shownStatement = null;
    pendingStatement = null;
    clearStatement();
    $("results").hidden = true;
    $("calculator").hidden = false;
    setStatus($("export-status"), "", "");
  }

  function onEditFigures() {
    returnToForm();
    $("calc-title").focus();
  }

  function onRecalculate() {
    returnToForm();
    rangeCards().forEach(function (card) {
      card.parentNode.removeChild(card);
    });
    $("calc-form").reset();
    addRange("");
    renumberRanges();
    $("calc-errors").hidden = true;
    $("calc-form").scrollIntoView({ block: "start" });
    $("member-name").focus();
  }

  // ---------- Downloads (built in the browser from the statement on the page) ----------

  function fileName(stmt, extension) {
    var room = stmt.room.replace(/[^A-Za-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || "room";
    var stamp = new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit"
    }).format(new Date());
    return "maintenance-arrears-statement-" + room + "-" + stamp + "." + extension;
  }

  function excelSheet(stmt) {
    var rows = [];
    var money = [];
    function push(cells) {
      rows.push(cells);
      return rows.length - 1;
    }
    function rupees(paise) {
      return paise / 100;
    }

    push(["D-HUB Project Management Consultancy: Maintenance Arrears Calculator"]);
    push(["Not legal advice. Worked out at run time from the figures entered. D-HUB does not save this statement."]);
    push([]);
    push(["Member name", stmt.member]);
    push(["Room or flat number", stmt.room]);
    push(["Generated", stmt.generated]);
    money.push([push(["Unpaid maintenance at the start (opening balance), Rs", rupees(stmt.pending)]), 1]);
    money.push([push(["Monthly maintenance, Rs", rupees(stmt.monthly)]), 1]);
    money.push([push(["Total unpaid maintenance at the end, Rs", rupees(stmt.principal)]), 1]);
    money.push([push(["Total simple interest, Rs", rupees(stmt.interestTotal)]), 1]);
    money.push([push(["Total due at the end of the period, Rs", rupees(stmt.final)]), 1]);
    push([]);
    push(["Interest method", INTEREST_METHOD]);
    if (stmt.highRate) {
      push(["Notice", RATE_NOTICE]);
    }
    push([]);
    push(["Range", "From", "To", "Months", "Rate (% a year)"]);
    stmt.ranges.forEach(function (range, i) {
      push(["Range " + (i + 1), monthLabel(range.from), monthLabel(range.to), range.to - range.from + 1, range.rate]);
    });
    push([]);
    push(["No.", "Month", "Rate (% a year)", "Monthly maintenance (Rs)", "Unpaid maintenance (Rs)", "Interest this month (Rs)", "Interest so far (Rs)", "Total due (Rs)"]);
    stmt.rows.forEach(function (row) {
      var r = push([row.no, row.month, row.rate, rupees(row.maintenance), rupees(row.principal), rupees(row.interest), rupees(row.interestSoFar), rupees(row.total)]);
      [3, 4, 5, 6, 7].forEach(function (c) {
        money.push([r, c]);
      });
    });
    var totals = push(["", "Totals for the period", "", rupees(stmt.totals.maintenance), "", rupees(stmt.totals.interest), "", ""]);
    money.push([totals, 3], [totals, 5]);
    var final = push(["", "Total due at the end of the selected period (unpaid maintenance + simple interest), Rs", "", "", "", "", "", rupees(stmt.final)]);
    money.push([final, 7]);
    push([]);
    push(["Prepared with the D-HUB Maintenance Arrears Calculator. Figures are an estimate, not legal advice."]);
    return { rows: rows, money: money };
  }

  function exportExcel(stmt) {
    var status = $("export-status");
    setStatus(status, "Preparing your Excel file…", "");
    loadLibrary(LIBRARIES.xlsx).then(function () {
      if (shownStatement !== stmt) {
        return;
      }
      var XLSX = window.XLSX;
      var sheet = excelSheet(stmt);
      var ws = XLSX.utils.aoa_to_sheet(sheet.rows);
      sheet.money.forEach(function (pair) {
        var ref = XLSX.utils.encode_cell({ r: pair[0], c: pair[1] });
        if (ws[ref] && typeof ws[ref].v === "number") {
          ws[ref].z = "#,##0.00";
        }
      });
      ws["!cols"] = [{ wch: 14 }, { wch: 34 }, { wch: 16 }, { wch: 24 }, { wch: 24 }, { wch: 24 }, { wch: 20 }, { wch: 18 }];
      var wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, ws, "Statement");
      XLSX.writeFile(wb, fileName(stmt, "xlsx"));
      setStatus(status, "Your Excel file is ready.", "success");
    }).catch(function () {
      if (shownStatement === stmt) {
        setStatus(status, "The Excel file could not be prepared. Please try again.", "error");
      }
    });
  }

  function exportPdf(stmt) {
    var status = $("export-status");
    setStatus(status, "Preparing your PDF…", "");
    loadLibrary(LIBRARIES.jspdf).then(function () {
      return loadLibrary(LIBRARIES.autotable);
    }).then(function () {
      if (shownStatement !== stmt) {
        return;
      }
      var jsPDF = window.jspdf.jsPDF;
      var doc = new jsPDF({ unit: "mm", format: "a4" });
      var header = [
        ["D-HUB Project Management Consultancy", 14, 16, 14, "bold"],
        ["Maintenance Arrears Calculator: statement", 14, 23, 11, "bold"],
        ["Not legal advice. Worked out at run time from the figures entered. D-HUB does not save this statement.", 14, 29, 8.5, "normal"]
      ];
      header.forEach(function (line) {
        doc.setFont("helvetica", line[4]);
        doc.setFontSize(line[3]);
        doc.text(line[0], line[1], line[2]);
      });
      doc.setFont("helvetica", "normal");
      doc.setFontSize(10);
      doc.text("Member: " + stmt.member, 14, 37);
      doc.text("Room or flat number: " + stmt.room, 110, 37);
      doc.text("Generated: " + stmt.generated, 14, 43);
      doc.text("Unpaid maintenance at the start (opening balance): Rs " + formatAmount(stmt.pending), 14, 49);
      doc.text("Monthly maintenance: Rs " + formatAmount(stmt.monthly), 14, 55);

      doc.setFontSize(9);
      var methodLines = doc.splitTextToSize(INTEREST_METHOD, 182);
      doc.text(methodLines, 14, 61);
      var nextY = 61 + methodLines.length * 4 + 2;
      if (stmt.highRate) {
        var noticeLines = doc.splitTextToSize("Notice: " + RATE_NOTICE, 182);
        doc.setTextColor(122, 31, 22);
        doc.text(noticeLines, 14, nextY);
        doc.setTextColor(0, 0, 0);
        nextY += noticeLines.length * 4 + 2;
      }

      doc.autoTable({
        startY: nextY + 2,
        head: [["Range", "From", "To", "Months", "Rate (% a year)"]],
        body: stmt.ranges.map(function (range, i) {
          return ["Range " + (i + 1), monthLabel(range.from), monthLabel(range.to), String(range.to - range.from + 1), String(range.rate)];
        }),
        styles: { fontSize: 9 },
        headStyles: { fillColor: [11, 61, 92] }
      });

      doc.autoTable({
        startY: doc.lastAutoTable.finalY + 6,
        head: [["No.", "Month", "Rate %", "Maintenance (Rs)", "Unpaid (Rs)", "Interest (Rs)", "Interest so far (Rs)", "Total due (Rs)"]],
        body: stmt.rows.map(function (row) {
          return [String(row.no), row.month, String(row.rate), formatAmount(row.maintenance), formatAmount(row.principal),
            formatAmount(row.interest), formatAmount(row.interestSoFar), formatAmount(row.total)];
        }),
        foot: [
          [{ content: "Totals for the period", colSpan: 3 }, formatAmount(stmt.totals.maintenance), "", formatAmount(stmt.totals.interest), "", ""],
          [{ content: "Total due at the end of the selected period (unpaid maintenance + simple interest)", colSpan: 7 }, formatAmount(stmt.final)]
        ],
        styles: { fontSize: 8 },
        headStyles: { fillColor: [11, 61, 92] },
        footStyles: { fillColor: [243, 246, 248], textColor: [11, 61, 92] },
        columnStyles: { 2: { halign: "right" }, 3: { halign: "right" }, 4: { halign: "right" }, 5: { halign: "right" }, 6: { halign: "right" }, 7: { halign: "right" } },
        margin: { left: 14, right: 14 }
      });

      doc.save(fileName(stmt, "pdf"));
      var names = stmt.member + " " + stmt.room;
      if (/[^\x00-\x7F]/.test(names)) {
        setStatus(status, "Your PDF is ready. Names in other scripts may not print correctly in the PDF. Use the Excel file for those.", "success");
      } else {
        setStatus(status, "Your PDF is ready.", "success");
      }
    }).catch(function () {
      if (shownStatement === stmt) {
        setStatus(status, "The PDF could not be prepared. Please try again.", "error");
      }
    });
  }

  // ---------- Set up ----------

  // Shows the contact step only when CONTACT_STEP_ON is true. Otherwise the figures open straight away.
  function applyContactMode() {
    if (CONTACT_STEP_ON) {
      $("calc-title").textContent = "Step 2 of 2: Enter the figures";
      if (isUnlocked()) {
        showCalculator(false);
      } else {
        $("gate").hidden = false;
      }
      return;
    }
    $("disclaimer-contacts").textContent = "At present D-HUB is not saving any contact details either. D-HUB is not saving any details of any data which is calculated and given out.";
    showCalculator(false);
  }

  function init() {
    $("gate-form").addEventListener("submit", onGateSubmit);
    $("calc-form").addEventListener("submit", onCalculate);
    $("add-range").addEventListener("click", onAddRange);
    $("range-list").addEventListener("click", onRangeListClick);
    $("range-list").addEventListener("input", onRangeListInput);
    $("disclaimer-cancel").addEventListener("click", closeDisclaimer);
    $("disclaimer-accept").addEventListener("click", onAcceptDisclaimer);
    document.addEventListener("keydown", function (event) {
      if (!$("disclaimer").hidden) {
        trapFocus(event);
      }
    });
    $("btn-edit-figures").addEventListener("click", onEditFigures);
    $("btn-recalc").addEventListener("click", onRecalculate);
    $("btn-excel").addEventListener("click", function () {
      if (shownStatement) {
        exportExcel(shownStatement);
      }
    });
    $("btn-pdf").addEventListener("click", function () {
      if (shownStatement) {
        exportPdf(shownStatement);
      }
    });

    addRange("");
    renumberRanges();
    applyContactMode();
  }

  init();
})();
