(function () {
  "use strict";

  var STORAGE_RECORDS = "avssp_records_v1";
  var STORAGE_ACTIVITY = "avssp_activity_v1";
  var STORAGE_QR = "avssp_qr_v1";
  var SESSION_USER = "avssp_session_v1";
  var STORAGE_VIEW = "avssp_active_view_v1";
  var STORAGE_ACTIVE_RECEIPT = "avssp_active_receipt_v1";

  var selectedRole = "basic";
  var selectedCategory = "annual";
  var currentUser = null;
  var pendingDonation = null;
  var activeReceiptNo = null;
  var editingReceiptNo = null;
  var receiptDirHandle = null;

  function $(id) {
    return document.getElementById(id);
  }

  function escapeHtml(str) {
    return String(str == null ? "" : str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function formatIst(iso) {
    try {
      return new Date(iso || Date.now()).toLocaleString("en-IN", {
        timeZone: "Asia/Kolkata",
        year: "numeric",
        month: "short",
        day: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
        hour12: true,
      });
    } catch (_) {
      return new Date(iso || Date.now()).toLocaleString();
    }
  }

  function formatMoney(val) {
    var num = Number(val) || 0;
    return "₹" + num.toLocaleString("en-IN", { maximumFractionDigits: 2 });
  }

  function loadJson(key, fallback) {
    try {
      var raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch (_) {
      return fallback;
    }
  }

  function saveJson(key, value) {
    try {
      localStorage.setItem(key, JSON.stringify(value));
    } catch (_) { }
  }

  function getRecords() {
    var list = loadJson(STORAGE_RECORDS, []);
    return Array.isArray(list) ? list : [];
  }

  function saveRecords(records) {
    saveJson(STORAGE_RECORDS, records);
  }

  function getActivityLog() {
    var list = loadJson(STORAGE_ACTIVITY, []);
    return Array.isArray(list) ? list : [];
  }

  function logActivity(action, receiptNo, details) {
    var entry = {
      time: formatIst(new Date().toISOString()),
      user: currentUser ? currentUser.name + " (" + currentUser.role + ")" : "guest",
      action: action,
      receiptNo: receiptNo || "-",
      details: details || "",
    };
    var logs = getActivityLog();
    logs.unshift(entry);
    if (logs.length > 200) logs.length = 200;
    saveJson(STORAGE_ACTIVITY, logs);

    try {
      fetch("/api/activity", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(entry),
        keepalive: true,
      }).catch(function () { });
    } catch (_) { }
  }

  function syncRecordPatch(receiptNo, patch) {
    try {
      fetch("/api/donations/" + encodeURIComponent(receiptNo), {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(patch),
        keepalive: true,
      }).catch(function () { });
    } catch (_) { }
  }

  async function syncFromServer() {
    try {
      var results = await Promise.all([
        fetch("/api/donations", { cache: "no-store" }),
        fetch("/api/activity", { cache: "no-store" }),
        fetch("/api/settings/qr", { cache: "no-store" }),
      ]);

      if (results[0].ok) {
        var dData = await results[0].json();
        if (Array.isArray(dData.records)) {
          saveRecords(dData.records);
        }
      }
      if (results[1].ok) {
        var aData = await results[1].json();
        if (Array.isArray(aData.logs)) {
          saveJson(STORAGE_ACTIVITY, aData.logs);
        }
      }
      if (results[2].ok) {
        var qData = await results[2].json();
        if (typeof qData.qr === "string" && qData.qr) {
          try { localStorage.setItem(STORAGE_QR, qData.qr); } catch (_) { }
          applyQrToDom();
        }
      }

      var adminSec = $("admin");
      if (adminSec && !adminSec.classList.contains("hidden")) renderAdmin();
      var basicSec = $("basicDashboard");
      if (basicSec && !basicSec.classList.contains("hidden")) renderBasicDashboard();
    } catch (_) { }
  }

  function applyQrToDom() {
    var qrData = null;
    try {
      qrData = localStorage.getItem(STORAGE_QR);
    } catch (_) { }

    var targets = [$("qrDisplay"), $("checkoutQr")];
    for (var i = 0; i < targets.length; i++) {
      var el = targets[i];
      if (!el) continue;
      if (qrData) {
        el.innerHTML = '<img alt="UPI QR" src="' + escapeHtml(qrData) + '">';
      } else {
        el.innerHTML = '<div class="qrplaceholder">▦<small>Upload QR in व्यवस्थापन</small></div>';
      }
    }
  }

  function applySessionUi() {
    var loginScreen = $("loginScreen");
    var appMain = $("appMain");
    var logoutNav = $("logoutNav");
    var basicDashNav = $("basicDashNav");
    var navAdmin = $("navAdmin");

    if (!currentUser) {
      if (loginScreen) loginScreen.classList.remove("hidden");
      if (appMain) appMain.classList.add("hidden");
      if (logoutNav) logoutNav.classList.add("hidden");
      if (basicDashNav) basicDashNav.classList.add("hidden");
      return;
    }

    if (loginScreen) loginScreen.classList.add("hidden");
    if (appMain) appMain.classList.remove("hidden");
    if (logoutNav) logoutNav.classList.remove("hidden");

    var savedView = null;
    try {
      savedView = localStorage.getItem(STORAGE_VIEW);
      if (!activeReceiptNo) {
        activeReceiptNo = localStorage.getItem(STORAGE_ACTIVE_RECEIPT);
      }
    } catch (_) { }

    if (currentUser.role === "admin") {
      if (basicDashNav) basicDashNav.classList.add("hidden");
      if (navAdmin) navAdmin.classList.remove("hidden");
    } else {
      if (basicDashNav) basicDashNav.classList.remove("hidden");
      if (navAdmin) navAdmin.classList.add("hidden");
    }

    var targetView = savedView || (currentUser.role === "admin" ? "admin" : "pay");
    if (targetView === "checkout" && !pendingDonation) targetView = "pay";
    if (targetView === "complete") {
      var found = activeReceiptNo ? findRecord(activeReceiptNo) : null;
      if (found) {
        renderReceiptPreview(found.record);
      } else {
        targetView = "pay";
      }
    }
    view(targetView);
  }

  window.selectRole = function (role) {
    selectedRole = role === "admin" ? "admin" : "basic";
    var basicTab = $("basicTab");
    var adminTab = $("adminTab");
    var loginError = $("loginError");
    if (basicTab) basicTab.classList.toggle("selected", selectedRole === "basic");
    if (adminTab) adminTab.classList.toggle("selected", selectedRole === "admin");
    if (loginError) loginError.textContent = "";
  };

  window.loginDemo = function (event) {
    if (event && event.preventDefault) event.preventDefault();
    var nameEl = $("loginName");
    var passEl = $("loginPass");
    var errEl = $("loginError");

    var name = nameEl ? nameEl.value.trim() : "";
    var pass = passEl ? passEl.value : "";

    if (!name || !pass) {
      if (errEl) errEl.textContent = "कृपया वापरकर्त्याचे नाव आणि पासवर्ड भरा.";
      return;
    }

    if (errEl) errEl.textContent = "";
    currentUser = { name: name, role: selectedRole };
    try {
      localStorage.setItem(SESSION_USER, JSON.stringify(currentUser));
      sessionStorage.setItem(SESSION_USER, JSON.stringify(currentUser));
      localStorage.removeItem(STORAGE_VIEW);
      localStorage.removeItem(STORAGE_ACTIVE_RECEIPT);
    } catch (_) { }

    logActivity("लॉगिन", "-", "भूमिका: " + selectedRole);
    applySessionUi();
  };

  window.logoutDemo = function () {
    logActivity("लॉगआउट", "-", "");
    currentUser = null;
    try {
      localStorage.removeItem(SESSION_USER);
      sessionStorage.removeItem(SESSION_USER);
      localStorage.removeItem(STORAGE_VIEW);
      localStorage.removeItem(STORAGE_ACTIVE_RECEIPT);
    } catch (_) { }
    var form = $("loginForm");
    if (form) form.reset();
    window.selectRole("basic");
    applySessionUi();
  };

  window.view = function (sectionId) {
    if (sectionId === "admin" && (!currentUser || currentUser.role !== "admin")) {
      sectionId = "pay";
    }
    var sections = ["pay", "checkout", "complete", "basicDashboard", "admin"];
    for (var i = 0; i < sections.length; i++) {
      var sec = $(sections[i]);
      if (sec) sec.classList.toggle("hidden", sections[i] !== sectionId);
    }

    var navPay = $("navPay");
    var navAdmin = $("navAdmin");
    var basicDashNav = $("basicDashNav");
    if (navPay) navPay.classList.toggle("active", sectionId === "pay" || sectionId === "checkout" || sectionId === "complete");
    if (navAdmin) navAdmin.classList.toggle("active", sectionId === "admin");
    if (basicDashNav) basicDashNav.classList.toggle("active", sectionId === "basicDashboard");

    if (sectionId === "admin") renderAdmin();
    if (sectionId === "basicDashboard") renderBasicDashboard();

    try {
      localStorage.setItem(STORAGE_VIEW, sectionId);
      if (activeReceiptNo) {
        localStorage.setItem(STORAGE_ACTIVE_RECEIPT, activeReceiptNo);
      }
    } catch (_) { }
  };

  window.category = function (type) {
    selectedCategory = type === "voluntary" ? "voluntary" : "annual";
    var annualBtn = $("annual");
    var voluntaryBtn = $("voluntary");
    var amountInput = $("amount");

    if (annualBtn) annualBtn.classList.toggle("selected", selectedCategory === "annual");
    if (voluntaryBtn) voluntaryBtn.classList.toggle("selected", selectedCategory === "voluntary");

    if (amountInput) {
      amountInput.readOnly = false;
      if (selectedCategory === "annual") {
        if (!amountInput.value) amountInput.value = "1000";
      } else {
        if (amountInput.value === "1000") amountInput.value = "";
        amountInput.focus();
      }
    }
  };

  function handlePaySubmit(event) {
    event.preventDefault();
    var nameEl = $("name");
    var phoneEl = $("phone");
    var amountEl = $("amount");

    var donorName = nameEl ? nameEl.value.trim() : "";
    var phone = phoneEl ? phoneEl.value.trim() : "";
    var amount = amountEl ? parseFloat(amountEl.value) : 0;

    if (!donorName || !/^[6-9][0-9]{9}$/.test(phone) || !(amount > 0)) {
      return;
    }

    pendingDonation = {
      name: donorName,
      phone: phone,
      category: selectedCategory === "annual" ? "वार्षिक वर्गणी / देणगी" : "इच्छुक देणगी",
      amount: amount,
      createdAt: new Date().toISOString(),
    };

    var summary = $("checkoutSummary");
    if (summary) {
      summary.textContent =
        pendingDonation.name +
        " (" +
        pendingDonation.phone +
        ") · " +
        pendingDonation.category +
        " · " +
        formatMoney(pendingDonation.amount);
    }

    var proofEl = $("proof");
    var utrEl = $("utrInput");
    var ocrState = $("ocrState");
    if (proofEl) proofEl.value = "";
    if (utrEl) utrEl.value = "";
    if (ocrState) ocrState.textContent = "स्क्रीनशॉट जोडल्यानंतर OCR चालवा.";

    applyQrToDom();
    view("checkout");
  }

  var tesseractPromise = null;

  function loadTesseract() {
    if (window.Tesseract && typeof window.Tesseract.recognize === "function") {
      return Promise.resolve(window.Tesseract);
    }
    if (tesseractPromise) return tesseractPromise;

    tesseractPromise = new Promise(function (resolve, reject) {
      var script = document.createElement("script");
      script.src = "https://cdn.jsdelivr.net/npm/tesseract.js@5/dist/tesseract.min.js";
      script.async = true;
      script.onload = function () {
        if (window.Tesseract && typeof window.Tesseract.recognize === "function") {
          resolve(window.Tesseract);
        } else {
          tesseractPromise = null;
          reject(new Error("Tesseract failed to initialize"));
        }
      };
      script.onerror = function () {
        tesseractPromise = null;
        reject(new Error("Failed to load Tesseract.js"));
      };
      document.head.appendChild(script);
    });
    return tesseractPromise;
  }

  function extractUtrFromText(text) {
    if (!text) return null;
    var lines = String(text).split(/\r?\n/);

    // 1. Prefer 12-digit numbers on lines mentioning UTR / UPI / RRN / Ref / Transaction
    for (var i = 0; i < lines.length; i++) {
      if (/(utr|upi|rrn|ref|transaction|txn|id)/i.test(lines[i])) {
        var nearMatch = lines[i].match(/(?<!\d)(\d{12})(?!\d)/);
        if (nearMatch) return nearMatch[1];
        var spacedNear = lines[i].replace(/[\s-]+/g, "").match(/(?<!\d)(\d{12})(?!\d)/);
        if (spacedNear) return spacedNear[1];
      }
    }

    // 2. Fallback: any standalone 12-digit number in the OCR text
    var exact = String(text).match(/(?<!\d)(\d{12})(?!\d)/);
    if (exact) return exact[1];

    // 3. Fallback: 12 digits separated by spaces or hyphens (e.g. "1234 5678 9012")
    var spaced = String(text).match(/(?<!\d)(?:\d[\s-]?){11}\d(?!\d)/);
    if (spaced) {
      var digits = spaced[0].replace(/\D/g, "");
      if (digits.length === 12) return digits;
    }

    return null;
  }

  function extractDateFromText(text) {
    var s = String(text || "").replace(/\s+/g, " ");
    var patterns = [
      /\b(\d{1,2}\s+(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec)[a-z]*[,\s]+\d{2,4}(?:[,\s]+(?:at\s+)?\d{1,2}:\d{2}(?::\d{2})?(?:\s*[ap]m)?)?)/i,
      /\b((?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec)[a-z]*\s+\d{1,2},?\s+\d{2,4}(?:[,\s]+(?:at\s+)?\d{1,2}:\d{2}(?::\d{2})?(?:\s*[ap]m)?)?)/i,
      /\b(\d{1,2}[\/-]\d{1,2}[\/-]\d{2,4}(?:[,\s]+(?:at\s+)?\d{1,2}:\d{2}(?::\d{2})?(?:\s*[ap]m)?)?)/i,
      /\b(\d{4}-\d{2}-\d{2}(?:[T\s]+\d{1,2}:\d{2}(?::\d{2})?(?:\s*[ap]m)?)?)/i,
    ];
    for (var i = 0; i < patterns.length; i++) {
      var m = s.match(patterns[i]);
      if (m && m[1]) return m[1].trim();
    }
    return null;
  }

  window.runOCR = async function () {
    var proofEl = $("proof");
    var ocrState = $("ocrState");
    var utrEl = $("utrInput");
    var utrDateEl = $("utrDateInput");

    if (!proofEl || !proofEl.files || !proofEl.files.length) {
      if (ocrState) ocrState.textContent = "कृपया प्रथम पेमेंट स्क्रीनशॉट निवडा.";
      return;
    }

    var file = proofEl.files[0];
    var fileMatch = file.name.match(/(?<!\d)(\d{12})(?!\d)/);
    if (fileMatch && utrEl) {
      utrEl.value = fileMatch[1];
      if (ocrState) ocrState.textContent = "फाइल नावातून १२ अंकी UTR आढळला: " + fileMatch[1];
      return;
    }

    if (ocrState) ocrState.textContent = "OCR लायब्ररी लोड होत आहे, कृपया प्रतीक्षा करा...";

    try {
      var Tesseract = await loadTesseract();
      var result = await Tesseract.recognize(file, "eng", {
        logger: function (m) {
          if (m && m.status === "recognizing text" && ocrState) {
            ocrState.textContent = "स्क्रीनशॉट तपासत आहे... " + Math.round((m.progress || 0) * 100) + "%";
          }
        },
      });

      var text = result && result.data ? result.data.text : "";
      var foundUtr = extractUtrFromText(text);
      var foundDate = extractDateFromText(text);

      if (foundUtr && utrEl) {
        utrEl.value = foundUtr;
      }
      if (foundDate && utrDateEl) {
        utrDateEl.value = foundDate;
      }

      if (foundUtr && foundDate) {
        if (ocrState) ocrState.textContent = "OCR मधून UTR (" + foundUtr + ") आणि दिनांक (" + foundDate + ") आढळले (कृपया तपासा).";
      } else if (foundUtr) {
        if (ocrState) ocrState.textContent = "OCR मधून १२ अंकी UTR आढळला: " + foundUtr + " (दिनांक स्वतः भरा/तपासा)";
      } else if (foundDate) {
        if (ocrState) ocrState.textContent = "OCR मधून दिनांक आढळला: " + foundDate + " (कृपया १२ अंकी UTR स्वतः भरा)";
      } else {
        if (ocrState) {
          ocrState.textContent =
            "स्क्रीनशॉटमधून १२ अंकी UTR स्पष्ट आढळला नाही (" +
            file.name +
            "). कृपया खाली स्वतः १२ अंकी UTR व दिनांक भरा.";
        }
      }
    } catch (_) {
      if (ocrState) {
        ocrState.textContent =
          "OCR चालवता आले नाही (" +
          file.name +
          "). कृपया इंटरनेट तपासा किंवा खाली १२ अंकी UTR स्वतः भरा.";
      }
    }
  };

  function generateReceiptNo(records) {
    var year = new Date().getFullYear();
    var maxNum = 0;
    for (var i = 0; i < records.length; i++) {
      var m = String((records[i] && records[i].receiptNo) || "").match(/(\d+)$/);
      if (m) {
        var n = parseInt(m[1], 10);
        if (n > maxNum) maxNum = n;
      }
    }
    return "AVSSP-" + year + "-27-" + String(maxNum + 1).padStart(4, "0");
  }

  function formatCategoryLabel(cat) {
    var s = String(cat || "").trim();
    if (s === "वार्षिक / देणगी" || s === "वार्षिक देणगी" || s === "वार्षिक  देणगी") {
      return "वार्षिक वर्गणी / देणगी";
    }
    return s || "-";
  }

  function renderReceiptPreview(record) {
    var preview = $("receiptPreview");
    if (!preview || !record) return;
    preview.innerHTML =
      "<h3>रजि. नं. : / 46451</h3>" +
      "<dl>" +
      "<dt>पावती क्रमांक</dt><dd>" + escapeHtml(record.receiptNo) + "</dd>" +
      "<dt>देणगीदार</dt><dd>" + escapeHtml(record.name) + "</dd>" +
      "<dt>मोबाइल</dt><dd>" + escapeHtml(record.phone) + "</dd>" +
      "<dt>प्रकार</dt><dd>" + escapeHtml(formatCategoryLabel(record.category)) + "</dd>" +
      "<dt>रक्कम</dt><dd>" + escapeHtml(formatMoney(record.amount)) + "</dd>" +
      "<dt>UTR / संदर्भ</dt><dd>" + escapeHtml(record.utr) + "</dd>" +
      "<dt>वेळ (IST)</dt><dd>" + escapeHtml(record.istTime) + "</dd>" +
      "<dt>स्थिती</dt><dd>" + escapeHtml(record.status) + "</dd>" +
      "</dl>";
  }

  window.simulate = async function () {
    if (!pendingDonation) {
      view("pay");
      return;
    }

    var utrEl = $("utrInput");
    var utr = utrEl ? utrEl.value.trim() : "";
    if (utr && !/^\d{12}$/.test(utr)) {
      var ocrState = $("ocrState");
      if (ocrState) ocrState.textContent = "UTR क्रमांक नेमका १२ अंकी असावा.";
      if (utrEl) utrEl.focus();
      return;
    }

    if (!utr) {
      utr = String(Date.now()).slice(-12).padStart(12, "0");
    }

    var records = getRecords();
    var duplicate = null;
    for (var i = 0; i < records.length; i++) {
      if (records[i].utr === utr && records[i].status !== "रद्द") {
        duplicate = records[i];
        break;
      }
    }

    if (duplicate) {
      var msg = $("duplicateMessage");
      var modal = $("duplicateModal");
      if (msg) {
        msg.textContent =
          "UTR " +
          utr +
          " आधीच पावती " +
          duplicate.receiptNo +
          " (" +
          duplicate.name +
          ") साठी नोंदलेला आहे.";
      }
      if (modal) modal.classList.remove("hidden");
      return;
    }

    var nowIso = new Date().toISOString();
    var utrDateEl = $("utrDateInput");
    var utrDate = utrDateEl ? utrDateEl.value.trim() : "";
    var record = {
      receiptNo: generateReceiptNo(records),
      name: pendingDonation.name,
      phone: pendingDonation.phone,
      category: pendingDonation.category,
      amount: pendingDonation.amount,
      utr: utr,
      status: "Online / Cash",
      createdAt: nowIso,
      istTime: utrDate || formatIst(nowIso),
      whatsappStatus: "प्रलंबित",
      pdfGenerated: false,
      createdBy: currentUser ? currentUser.name : "guest",
      audit: [
        { step: "नोंदणी", time: formatIst(pendingDonation.createdAt), note: pendingDonation.category },
        { step: "चाचणी पेमेंट", time: formatIst(nowIso), note: "UTR: " + utr },
      ],
    };

    try {
      var apiRes = await fetch("/api/donations", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(record),
      });
      if (apiRes.status === 409) {
        var conflict = await apiRes.json();
        var dupInfo = conflict && conflict.duplicate ? conflict.duplicate : null;
        var dupMsg = $("duplicateMessage");
        var dupModal = $("duplicateModal");
        if (dupMsg) {
          dupMsg.textContent =
            "UTR " +
            utr +
            " आधीच पावती " +
            (dupInfo ? dupInfo.receiptNo + " (" + dupInfo.name + ")" : "") +
            " साठी नोंदलेला आहे.";
        }
        if (dupModal) dupModal.classList.remove("hidden");
        return;
      }
      if (apiRes.ok) {
        var savedJson = await apiRes.json();
        if (savedJson && savedJson.record) record = savedJson.record;
      }
    } catch (_) { }

    records.unshift(record);
    saveRecords(records);
    activeReceiptNo = record.receiptNo;
    logActivity("पावती तयार", record.receiptNo, formatMoney(record.amount) + " · " + record.name);

    var payForm = $("payForm");
    if (payForm) payForm.reset();
    window.category("annual");

    renderReceiptPreview(record);
    view("complete");
  };

  window.closeDuplicate = function () {
    var modal = $("duplicateModal");
    if (modal) modal.classList.add("hidden");
  };

  function findRecord(receiptNo) {
    var records = getRecords();
    for (var i = 0; i < records.length; i++) {
      if (records[i].receiptNo === receiptNo) return { records: records, index: i, record: records[i] };
    }
    return null;
  }

  function getReceiptPdfFileName(record) {
    var donorName = String((record && record.name) || "")
      .trim()
      .replace(/\s+/g, "_")
      .replace(/[^A-Za-z0-9_-]/g, "")
      .replace(/_+/g, "_")
      .replace(/^_+|_+$/g, "");
    var receiptNo = String((record && record.receiptNo) || "AVSSP-Receipt").replace(/[^A-Za-z0-9_-]/g, "");
    return (donorName ? donorName + "_" + receiptNo : receiptNo) + ".pdf";
  }

  function loadLogoImage(src) {
    return new Promise(function (resolve) {
      var img = new Image();
      img.onload = function () { resolve(img); };
      img.onerror = function () { resolve(null); };
      img.src = src;
    });
  }

  function blobToBase64(blob) {
    return new Promise(function (resolve) {
      var reader = new FileReader();
      reader.onloadend = function () {
        var res = String(reader.result || "");
        var comma = res.indexOf(",");
        resolve(comma >= 0 ? res.slice(comma + 1) : "");
      };
      reader.onerror = function () { resolve(""); };
      reader.readAsDataURL(blob);
    });
  }

  async function savePdfToDesktopFolder(fileName, blob) {
    try {
      var pdfBase64 = await blobToBase64(blob);
      if (!pdfBase64) return;
      await fetch("/api/receipts/save", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ fileName: fileName, pdfBase64: pdfBase64 }),
      });
    } catch (_) { }
  }

  async function triggerPdfDownload(record, pdfBlob) {
    var blob = pdfBlob || (await buildReceiptPdfBlob(record));
    var fileName = getReceiptPdfFileName(record);
    await savePdfToDesktopFolder(fileName, blob);
    var url = URL.createObjectURL(blob);
    var a = document.createElement("a");
    a.href = url;
    a.download = fileName;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 4000);
    return { blob: blob, fileName: fileName };
  }

  window.downloadReceiptPdf = async function (receiptNo) {
    var targetNo = receiptNo || activeReceiptNo;
    var found = targetNo ? findRecord(targetNo) : null;
    if (found) {
      found.record.pdfGenerated = true;
      found.record.audit.push({ step: "PDF डाउनलोड", time: formatIst(), note: "PDF जतन" });
      saveRecords(found.records);
      syncRecordPatch(found.record.receiptNo, {
        pdfGenerated: true,
        audit: found.record.audit,
      });
      logActivity("PDF डाउनलोड", found.record.receiptNo, found.record.name);
      renderReceiptPreview(found.record);
      activeReceiptNo = found.record.receiptNo;
      await triggerPdfDownload(found.record);
    }
  };

  async function buildReceiptPdfBlob(record) {
    var logoImg = await loadLogoImage("/avss-logo.jpg");
    var canvas = document.createElement("canvas");
    var w = 1240;
    var h = 1520;
    canvas.width = w;
    canvas.height = h;
    var ctx = canvas.getContext("2d");

    ctx.fillStyle = "#fcf6ea";
    ctx.fillRect(0, 0, w, h);

    ctx.fillStyle = "#fffdf8";
    ctx.fillRect(60, 60, w - 120, h - 120);

    ctx.strokeStyle = "#c89b3c";
    ctx.lineWidth = 6;
    ctx.strokeRect(60, 60, w - 120, h - 120);
    ctx.lineWidth = 2;
    ctx.strokeRect(76, 76, w - 152, h - 152);

    if (logoImg) {
      var logoSize = 140;
      var drawLogoAt = function (lx, ly) {
        var cx = lx + logoSize / 2;
        var cy = ly + logoSize / 2;
        ctx.save();
        ctx.beginPath();
        ctx.arc(cx, cy, logoSize / 2, 0, Math.PI * 2);
        ctx.closePath();
        ctx.clip();
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(lx, ly, logoSize, logoSize);
        ctx.drawImage(logoImg, lx, ly, logoSize, logoSize);
        ctx.restore();

        ctx.strokeStyle = "#c89b3c";
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.arc(cx, cy, logoSize / 2, 0, Math.PI * 2);
        ctx.stroke();
      };
      drawLogoAt(w - 115 - logoSize, 102);
    }

    ctx.textAlign = "center";
    ctx.fillStyle = "#7f1d1d";
    ctx.font = "bold 46px 'Noto Sans Devanagari', 'Segoe UI', sans-serif";
    ctx.fillText("अखिल वैश्य सोनार संघ पुणे", w / 2, 175);

    ctx.fillStyle = "#92400e";
    ctx.font = "bold 34px 'Noto Sans Devanagari', 'Segoe UI', sans-serif";
    ctx.fillText("रजि. नं. : एफ / 46451", w / 2, 235);

    ctx.strokeStyle = "#e5d3a7";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(120, 275);
    ctx.lineTo(w - 120, 275);
    ctx.stroke();

    var rows = [
      ["पावती क्रमांक", String(record.receiptNo || "-")],
      ["देणगीदार", String(record.name || "-")],
      ["मोबाइल", String(record.phone || "-")],
      ["प्रकार", formatCategoryLabel(record.category)],
      ["रक्कम", formatMoney(record.amount)],
      ["UTR / संदर्भ", String(record.utr || "-")],
      ["वेळ (IST)", String(record.istTime || "-")],
      ["स्थिती", String(record.status || "-")],
    ];

    var y = 365;
    var rowStep = 105;
    for (var i = 0; i < rows.length; i++) {
      ctx.textAlign = "left";
      ctx.fillStyle = "#6b7280";
      ctx.font = "30px 'Noto Sans Devanagari', 'Segoe UI', sans-serif";
      ctx.fillText(rows[i][0], 130, y);

      ctx.fillStyle = "#1f2937";
      ctx.font = "bold 32px 'Noto Sans Devanagari', 'Segoe UI', sans-serif";
      ctx.fillText(rows[i][1], 490, y);

      if (i < rows.length - 1) {
        ctx.strokeStyle = "#f1e6ce";
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(130, y + 36);
        ctx.lineTo(w - 130, y + 36);
        ctx.stroke();
      }
      y += rowStep;
    }

    ctx.textAlign = "left";
    ctx.fillStyle = "#78716c";
    ctx.font = "20px 'Noto Sans Devanagari', 'Segoe UI', sans-serif";
    ctx.fillText("पावती तयार: " + formatIst(new Date().toISOString()), 130, h - 225);

    ctx.textAlign = "right";
    ctx.fillStyle = "#78716c";
    ctx.font = "18px 'Noto Sans Devanagari', 'Segoe UI', sans-serif";
    var noSigText = "डीजीटल रीसीट स्वाक्षरी गरज नाही";
    var noSigWidth = ctx.measureText(noSigText).width;
    ctx.fillText(noSigText, w - 130, h - 198);

    ctx.textAlign = "center";
    ctx.fillStyle = "#57534e";
    ctx.font = "bold 22px 'Noto Sans Devanagari', 'Segoe UI', sans-serif";
    ctx.fillText("कोषाध्यक्ष", w - 130 - noSigWidth / 2, h - 225);

    ctx.textAlign = "center";
    ctx.fillStyle = "#78716c";
    ctx.font = "bold 24px 'Noto Sans Devanagari', 'Segoe UI', sans-serif";
    ctx.fillText("पैमेन्ट आनलाईन जमा झाल्यास ही पावती ग्राह्य धरली जाईल", w / 2, h - 150);
    ctx.font = "24px 'Noto Sans Devanagari', 'Segoe UI', sans-serif";
    ctx.fillText("अखिल वैश्य सोनार संघ पुणे पुणे जिल्हा आणी परिसर", w / 2, h - 108);

    var dataUrl = canvas.toDataURL("image/jpeg", 0.92);
    var b64 = dataUrl.split(",")[1];
    var bin = atob(b64);
    var imgBytes = new Uint8Array(bin.length);
    for (var j = 0; j < bin.length; j++) {
      imgBytes[j] = bin.charCodeAt(j);
    }

    var pageW = 595;
    var pageH = 842;
    var drawW = 535;
    var drawH = Math.round((drawW * h) / w);
    var drawX = Math.round((pageW - drawW) / 2);
    var drawY = Math.round((pageH - drawH) / 2);

    var encoder = new TextEncoder();
    var parts = [];
    var offsets = [0];
    var pos = 0;

    function pushStr(str) {
      var bytes = encoder.encode(str);
      parts.push(bytes);
      pos += bytes.length;
    }

    function pushObj(id, bodyStr, streamBytes) {
      offsets[id] = pos;
      pushStr(id + " 0 obj\n" + bodyStr + "\n");
      if (streamBytes) {
        pushStr("stream\n");
        parts.push(streamBytes);
        pos += streamBytes.length;
        pushStr("\nendstream\n");
      }
      pushStr("endobj\n");
    }

    pushStr("%PDF-1.4\n");
    pushObj(1, "<< /Type /Catalog /Pages 2 0 R >>");
    pushObj(2, "<< /Type /Pages /Kids [3 0 R] /Count 1 >>");
    pushObj(
      3,
      "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 " + pageW + " " + pageH + "] /Resources << /XObject << /Im0 4 0 R >> >> /Contents 5 0 R >>"
    );
    pushObj(
      4,
      "<< /Type /XObject /Subtype /Image /Width " + w + " /Height " + h + " /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length " + imgBytes.length + " >>",
      imgBytes
    );
    var contentStr = "q\n" + drawW + " 0 0 " + drawH + " " + drawX + " " + drawY + " cm\n/Im0 Do\nQ\n";
    pushObj(5, "<< /Length " + contentStr.length + " >>", encoder.encode(contentStr));

    var xrefPos = pos;
    pushStr("xref\n0 6\n0000000000 65535 f \n");
    for (var k = 1; k <= 5; k++) {
      var offStr = String(offsets[k]);
      while (offStr.length < 10) offStr = "0" + offStr;
      pushStr(offStr + " 00000 n \n");
    }
    pushStr("trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n" + xrefPos + "\n%%EOF");

    return new Blob(parts, { type: "application/pdf" });
  }

  window.shareReceiptPdf = async function (receiptNo) {
    var targetNo = receiptNo || activeReceiptNo;
    var found = targetNo ? findRecord(targetNo) : null;
    if (!found) return;
    var r = found.record;
    r.pdfGenerated = true;
    r.whatsappStatus = "पाठवले";
    r.audit.push({ step: "WhatsApp", time: formatIst(), note: r.phone });
    saveRecords(found.records);
    syncRecordPatch(r.receiptNo, {
      pdfGenerated: true,
      whatsappStatus: r.whatsappStatus,
      audit: r.audit,
    });
    logActivity("WhatsApp शेअर", r.receiptNo, r.phone);

    var text =
      "अखिल वैश्य सोनार संघ पुणे -  वार्षिक वर्गणी / देणगी \n" +
      "पावती क्र.: " + r.receiptNo + "\n" +
      "देणगीदार: " + r.name + "\n" +
      "प्रकार: " + r.category + "\n" +
      "रक्कम: " + formatMoney(r.amount) + "\n" +
      "UTR: " + r.utr;

    var cleanPhone = String(r.phone || "").replace(/\D/g, "");
    var waPhone = cleanPhone.length === 10 ? "91" + cleanPhone : cleanPhone;
    var waUrl = "whatsapp://send?phone=" + encodeURIComponent(waPhone) + "&text=" + encodeURIComponent(text);

    // Open WhatsApp immediately without waiting for PDF canvas/API save
    window.location.href = waUrl;

    buildReceiptPdfBlob(r)
      .then(function (pdfBlob) {
        return triggerPdfDownload(r, pdfBlob);
      })
      .catch(function () { });
  };

  function renderBasicDashboard() {
    var records = getRecords();
    var userRecords = records.filter(function (r) {
      return !currentUser || r.createdBy === currentUser.name;
    });
    var active = userRecords.filter(function (r) { return r.status !== "रद्द"; });
    var total = active.reduce(function (sum, r) { return sum + (Number(r.amount) || 0); }, 0);

    var metricsEl = $("basicMetrics");
    if (metricsEl) {
      metricsEl.innerHTML =
        '<div class="metric"><small>एकूण देणगी</small><strong>' + escapeHtml(formatMoney(total)) + "</strong></div>" +
        '<div class="metric"><small>पावत्या</small><strong>' + active.length + "</strong></div>" +
        '<div class="metric"><small>रद्द नोंदी</small><strong>' + (userRecords.length - active.length) + "</strong></div>" +
        '<div class="metric"><small>वापरकर्ता</small><strong>' + escapeHtml(currentUser ? currentUser.name : "-") + "</strong></div>";
    }

    var tbody = $("basicReceiptRows");
    if (tbody) {
      if (!userRecords.length) {
        tbody.innerHTML = '<tr><td colspan="4">अजून पावत्या नाहीत.</td></tr>';
      } else {
        tbody.innerHTML = userRecords
          .map(function (r) {
            return (
              "<tr>" +
              "<td>" + escapeHtml(r.receiptNo) + "</td>" +
              "<td>" + escapeHtml(r.name) + "</td>" +
              "<td>" + escapeHtml(formatMoney(r.amount)) + "</td>" +
              '<td>' +
              '<button type="button" class="btn secondary" onclick="downloadReceiptPdf(\'' + escapeHtml(r.receiptNo) + '\')">PDF</button>' +
              '<button type="button" class="btn secondary" onclick="shareReceiptPdf(\'' + escapeHtml(r.receiptNo) + '\')">WhatsApp</button>' +
              "</td>" +
              "</tr>"
            );
          })
          .join("");
      }
    }
  }

  window.renderAdmin = function () {
    var records = getRecords();
    var searchVal = ($("search") ? $("search").value : "").trim().toLowerCase();
    var filterVal = $("filter") ? $("filter").value : "";
    var dateVal = $("dateFilter") ? $("dateFilter").value : "";

    var filtered = records.filter(function (r) {
      var matchSearch =
        !searchVal ||
        (r.name && r.name.toLowerCase().indexOf(searchVal) !== -1) ||
        (r.receiptNo && r.receiptNo.toLowerCase().indexOf(searchVal) !== -1) ||
        (r.utr && r.utr.indexOf(searchVal) !== -1);
      var matchCat = !filterVal || r.category === filterVal;
      var matchDate = !dateVal || (r.createdAt && r.createdAt.slice(0, 10) === dateVal);
      return matchSearch && matchCat && matchDate;
    });

    var active = records.filter(function (r) { return r.status !== "रद्द"; });
    var totalAmt = active.reduce(function (s, r) { return s + (Number(r.amount) || 0); }, 0);
    var annualAmt = active
      .filter(function (r) { return r.category === "वार्षिक /  देणगी"; })
      .reduce(function (s, r) { return s + (Number(r.amount) || 0); }, 0);
    var voluntaryAmt = totalAmt - annualAmt;

    var metricsEl = $("metrics");
    if (metricsEl) {
      metricsEl.innerHTML =
        '<div class="metric"><small>एकूण संकलन</small><strong>' + escapeHtml(formatMoney(totalAmt)) + "</strong></div>" +
        '<div class="metric"><small>सक्रिय पावत्या</small><strong>' + active.length + "</strong></div>" +
        '<div class="metric"><small>रद्द नोंदी</small><strong>' + (records.length - active.length) + "</strong></div>" +
        '<div class="metric"><small>PDF तयार</small><strong>' + active.filter(function (r) { return r.pdfGenerated; }).length + "</strong></div>";
    }

    var monthlyEl = $("monthlyChart");
    if (monthlyEl) {
      var byMonth = {};
      for (var i = 0; i < active.length; i++) {
        var m = (active[i].createdAt || "").slice(0, 7) || "इतर";
        byMonth[m] = (byMonth[m] || 0) + (Number(active[i].amount) || 0);
      }
      var months = Object.keys(byMonth).sort();
      var maxM = months.reduce(function (mx, k) { return Math.max(mx, byMonth[k]); }, 1);
      monthlyEl.innerHTML = months.length
        ? months
          .map(function (m) {
            var pct = Math.round((byMonth[m] / maxM) * 100);
            return (
              '<div class="chartrow"><span>' + escapeHtml(m) + '</span><div class="charttrack"><div style="width:' + pct + '%"></div></div><b>' + escapeHtml(formatMoney(byMonth[m])) + "</b></div>"
            );
          })
          .join("")
        : '<p class="muted">अद्याप नोंदी नाहीत.</p>';
    }

    var pipelineEl = $("pipeline");
    if (pipelineEl) {
      var waSent = active.filter(function (r) { return r.whatsappStatus === "पाठवले"; }).length;
      var pdfCount = active.filter(function (r) { return r.pdfGenerated; }).length;
      pipelineEl.innerHTML =
        '<div class="pipeline">' +
        "<span>नोंदणी: " + records.length + "</span>" +
        "<span>पूर्ण: " + active.length + "</span>" +
        "<span>PDF: " + pdfCount + "</span>" +
        "<span>WhatsApp: " + waSent + "</span>" +
        "</div>";
    }

    var statusStatsEl = $("statusStats");
    if (statusStatsEl) {
      statusStatsEl.innerHTML =
        '<p class="muted">सक्रिय: <b>' + active.length + "</b> · रद्द: <b>" + (records.length - active.length) + "</b></p>";
    }

    var breakdownEl = $("breakdown");
    if (breakdownEl) {
      var annualPct = totalAmt ? Math.round((annualAmt / totalAmt) * 100) : 0;
      var volPct = totalAmt ? 100 - annualPct : 0;
      breakdownEl.innerHTML =
        "<p>वार्षिक देणगी: <b>" + escapeHtml(formatMoney(annualAmt)) + "</b> (" + annualPct + '%)</p><div class="bar"><span style="width:' + annualPct + '%"></span></div>' +
        "<p>इच्छुक देणगी: <b>" + escapeHtml(formatMoney(voluntaryAmt)) + "</b> (" + volPct + '%)</p><div class="bar"><span style="width:' + volPct + '%"></span></div>';
    }

    var rowsEl = $("rows");
    if (rowsEl) {
      rowsEl.innerHTML = filtered.length
        ? filtered
          .map(function (r) {
            return (
              "<tr>" +
              "<td>" + escapeHtml(r.receiptNo) + "<small>UTR: " + escapeHtml(r.utr) + "</small></td>" +
              "<td>" + escapeHtml(r.name) + "<small>" + escapeHtml(r.phone) + "</small></td>" +
              "<td>" + escapeHtml(r.category) + "</td>" +
              "<td>" + escapeHtml(formatMoney(r.amount)) + "</td>" +
              "<td>" + escapeHtml(r.istTime) + "</td>" +
              '<td><span class="badge' + (r.status === "रद्द" ? " pending" : "") + '">' + escapeHtml(r.status) + "</span></td>" +
              "</tr>"
            );
          })
          .join("")
        : '<tr><td colspan="6">कोणतीही नोंद आढळली नाही.</td></tr>';
    }

    var auditEl = $("auditTrail");
    if (auditEl) {
      auditEl.innerHTML = filtered.length
        ? filtered
          .slice(0, 20)
          .map(function (r) {
            var steps = (r.audit || [])
              .map(function (a) {
                return '<div class="trailstep"><span>' + escapeHtml(a.step) + " · " + escapeHtml(a.note || "") + "</span><b>" + escapeHtml(a.time) + "</b></div>";
              })
              .join("");
            return '<details class="trail"><summary>' + escapeHtml(r.receiptNo) + " — " + escapeHtml(r.name) + " (" + escapeHtml(r.status) + ")</summary>" + steps + "</details>";
          })
          .join("")
        : '<p class="muted">ऑडिट नोंदी उपलब्ध नाहीत.</p>';
    }

    var actRows = $("adminActivityRows");
    if (actRows) {
      var logs = getActivityLog();
      actRows.innerHTML = logs.length
        ? logs
          .slice(0, 50)
          .map(function (l) {
            return (
              "<tr><td>" + escapeHtml(l.time) + "</td><td>" + escapeHtml(l.user) + "</td><td>" + escapeHtml(l.action) + "</td><td>" + escapeHtml(l.receiptNo) + "</td><td>" + escapeHtml(l.details) + "</td></tr>"
            );
          })
          .join("")
        : '<tr><td colspan="5">अद्याप कृती नोंद नाही.</td></tr>';
    }

    var manageRows = $("manageRecordRows");
    if (manageRows) {
      manageRows.innerHTML = records.length
        ? records
          .map(function (r) {
            return (
              "<tr>" +
              "<td>" + escapeHtml(r.receiptNo) + "</td>" +
              "<td>" + escapeHtml(r.name) + "</td>" +
              "<td>" + escapeHtml(r.status) + "</td>" +
              "<td>" +
              '<button type="button" class="btn secondary" onclick="openRecordEdit(\'' + escapeHtml(r.receiptNo) + '\')">संपादित</button>' +
              (r.status !== "रद्द"
                ? '<button type="button" class="btn secondary" onclick="cancelRecord(\'' + escapeHtml(r.receiptNo) + '\')">रद्द करा</button>'
                : "") +
              "</td></tr>"
            );
          })
          .join("")
        : '<tr><td colspan="4">नोंदी नाहीत.</td></tr>';
    }

    var archiveRows = $("receiptArchiveRows");
    if (archiveRows) {
      archiveRows.innerHTML = records.length
        ? records
          .map(function (r) {
            return (
              "<tr>" +
              "<td>" + escapeHtml(r.receiptNo) + "</td>" +
              "<td>" + escapeHtml(r.name) + "</td>" +
              "<td>" + (r.pdfGenerated ? "डाउनलोड केले" : "प्रलंबित") + "</td>" +
              '<td>' +
              '<button type="button" class="btn secondary" onclick="downloadReceiptPdf(\'' + escapeHtml(r.receiptNo) + '\')">PDF</button>' +
              '<button type="button" class="btn secondary" onclick="shareReceiptPdf(\'' + escapeHtml(r.receiptNo) + '\')">WhatsApp</button>' +
              "</td>" +
              "</tr>"
            );
          })
          .join("")
        : '<tr><td colspan="4">अजून पावत्या नाहीत.</td></tr>';
    }
  };

  window.openRecordEdit = function (receiptNo) {
    var found = findRecord(receiptNo);
    if (!found) return;
    editingReceiptNo = receiptNo;
    if ($("editRecordName")) $("editRecordName").value = found.record.name;
    if ($("editRecordPhone")) $("editRecordPhone").value = found.record.phone;
    if ($("editRecordReason")) $("editRecordReason").value = "";
    if ($("editRecordModal")) $("editRecordModal").classList.remove("hidden");
  };

  window.closeRecordEdit = function () {
    editingReceiptNo = null;
    if ($("editRecordModal")) $("editRecordModal").classList.add("hidden");
  };

  window.saveEditedRecord = function (event) {
    if (event && event.preventDefault) event.preventDefault();
    if (!editingReceiptNo) return;
    var found = findRecord(editingReceiptNo);
    if (!found) return;

    var newName = $("editRecordName") ? $("editRecordName").value.trim() : "";
    var newPhone = $("editRecordPhone") ? $("editRecordPhone").value.trim() : "";
    var reason = $("editRecordReason") ? $("editRecordReason").value.trim() : "";

    if (!newName || !/^[6-9][0-9]{9}$/.test(newPhone) || !reason) return;

    found.record.name = newName;
    found.record.phone = newPhone;
    found.record.audit.push({ step: "दुरुस्ती", time: formatIst(), note: reason });
    saveRecords(found.records);
    syncRecordPatch(found.record.receiptNo, {
      name: newName,
      phone: newPhone,
      audit: found.record.audit,
    });
    logActivity("नोंद संपादित", found.record.receiptNo, reason);
    window.closeRecordEdit();
    renderAdmin();
  };

  window.cancelRecord = function (receiptNo) {
    var found = findRecord(receiptNo);
    if (!found) return;
    found.record.status = "रद्द";
    found.record.audit.push({ step: "रद्द", time: formatIst(), note: "प्रशासकाद्वारे रद्द" });
    saveRecords(found.records);
    syncRecordPatch(found.record.receiptNo, {
      status: "रद्द",
      audit: found.record.audit,
    });
    logActivity("नोंद रद्द", found.record.receiptNo, found.record.name);
    renderAdmin();
  };

  window.exportCsv = function () {
    var records = getRecords();
    var headers = ["ReceiptNo", "Name", "Phone", "Category", "Amount", "UTR", "ISTTime", "Status"];
    var lines = [headers.join(",")];
    for (var i = 0; i < records.length; i++) {
      var r = records[i];
      var row = [r.receiptNo, r.name, r.phone, r.category, r.amount, r.utr, r.istTime, r.status].map(function (v) {
        return '"' + String(v == null ? "" : v).replace(/"/g, '""') + '"';
      });
      lines.push(row.join(","));
    }

    var blob = new Blob(["\uFEFF" + lines.join("\n")], { type: "text/csv;charset=utf-8;" });
    var url = URL.createObjectURL(blob);
    var fallback = $("reportDownloadFallback");
    if (fallback) {
      fallback.href = url;
      fallback.download = "avssp-donations.csv";
      fallback.hidden = false;
    }

    var a = document.createElement("a");
    a.href = url;
    a.download = "avssp-donations.csv";
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    logActivity("CSV अहवाल", "-", records.length + " नोंदी");
  };

  window.chooseReceiptFolder = async function () {
    var status = $("receiptFolderStatus");
    if (!window.showDirectoryPicker) {
      if (status) status.textContent = "हा ब्राउझर थेट फोल्डर निवडीस समर्थन देत नाही; PDF Downloads मध्ये जतन होईल.";
      return;
    }
    try {
      receiptDirHandle = await window.showDirectoryPicker();
      if (status) status.textContent = "फोल्डर निवडला: " + receiptDirHandle.name;
    } catch (_) {
      if (status) status.textContent = "फोल्डर निवड रद्द केली.";
    }
  };

  window.saveAllReceipts = async function () {
    var records = getRecords();
    var status = $("receiptFolderStatus");
    if (!records.length) {
      if (status) status.textContent = "जतन करण्यासाठी पावत्या उपलब्ध नाहीत.";
      return;
    }

    if (receiptDirHandle && receiptDirHandle.getFileHandle) {
      try {
        for (var i = 0; i < records.length; i++) {
          var r = records[i];
          var fh = await receiptDirHandle.getFileHandle(r.receiptNo + ".json", { create: true });
          var writable = await fh.createWritable();
          await writable.write(JSON.stringify(r, null, 2));
          await writable.close();
        }
        if (status) status.textContent = records.length + " पावत्या फोल्डरमध्ये जतन केल्या.";
        logActivity("सर्व पावत्या जतन", "-", records.length + " फाइल्स");
        return;
      } catch (_) { }
    }

    window.backupAVSSP();
  };

  window.backupAVSSP = function () {
    var payload = {
      exportedAt: new Date().toISOString(),
      records: getRecords(),
      activityLog: getActivityLog(),
      qr: (function () {
        try { return localStorage.getItem(STORAGE_QR); } catch (_) { return null; }
      })(),
    };
    var blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
    var url = URL.createObjectURL(blob);
    var a = document.createElement("a");
    a.href = url;
    a.download = "avssp-backup-" + new Date().toISOString().slice(0, 10) + ".json";
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    logActivity("बॅकअप डाउनलोड", "-", payload.records.length + " नोंदी");
    if ($("backupState")) $("backupState").textContent = "बॅकअप डाउनलोड पूर्ण झाले.";
  };

  window.restoreAVSSP = function () {
    var fileEl = $("avsspRestoreFile");
    var stateEl = $("backupState");
    if (!fileEl || !fileEl.files || !fileEl.files.length) {
      if (stateEl) stateEl.textContent = "कृपया Restore करण्यासाठी JSON फाइल निवडा.";
      return;
    }

    var reader = new FileReader();
    reader.onload = function () {
      try {
        var data = JSON.parse(String(reader.result || "{}"));
        if (!Array.isArray(data.records)) throw new Error("Invalid backup");
        saveRecords(data.records);
        if (Array.isArray(data.activityLog)) saveJson(STORAGE_ACTIVITY, data.activityLog);
        if (typeof data.qr === "string") {
          try { localStorage.setItem(STORAGE_QR, data.qr); } catch (_) { }
          applyQrToDom();
        }
        logActivity("बॅकअप Restore", "-", data.records.length + " नोंदी");
        if (stateEl) stateEl.textContent = "Restore यशस्वी! " + data.records.length + " नोंदी पुनर्संचयित केल्या.";
        renderAdmin();
      } catch (_) {
        if (stateEl) stateEl.textContent = "अवैध बॅकअप फाइल.";
      }
    };
    reader.readAsText(fileEl.files[0]);
  };

  function init() {
    var payForm = $("payForm");
    if (payForm) payForm.addEventListener("submit", handlePaySubmit);

    var qrUpload = $("qrUpload");
    if (qrUpload) {
      qrUpload.addEventListener("change", function () {
        if (!qrUpload.files || !qrUpload.files.length) return;
        var reader = new FileReader();
        reader.onload = function () {
          var qrVal = String(reader.result || "");
          try { localStorage.setItem(STORAGE_QR, qrVal); } catch (_) { }
          applyQrToDom();
          try {
            fetch("/api/settings/qr", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ qr: qrVal }),
            }).catch(function () { });
          } catch (_) { }
          logActivity("QR अपडेट", "-", "नवीन QR प्रतिमा अपलोड");
        };
        reader.readAsDataURL(qrUpload.files[0]);
      });
    }

    try {
      var saved = localStorage.getItem(SESSION_USER) || sessionStorage.getItem(SESSION_USER);
      if (saved) currentUser = JSON.parse(saved);
    } catch (_) { }

    applyQrToDom();
    applySessionUi();
    syncFromServer();
  }

  window.initAvsspPortal = init;

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
