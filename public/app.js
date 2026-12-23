(() => {
  const STORAGE_KEY = 'atc_admission_state_v1';

  const state = {
    applicationId: null,
    currentStep: 1,
    application: null,
    pollTimer: null,
  };

  // --- Accessible Error & :user-invalid Sync + Fallback ---
  const announcer = document.createElement('div');
  announcer.setAttribute('aria-live', 'polite');
  announcer.classList.add('visually-hidden');
  document.body.append(announcer);

  let announceTimer;
  let announcedField;
  const flagged = new WeakSet();
  const announced = new WeakSet();
  const dirtyState = new WeakMap();
  const supportsUserInvalid = typeof CSS !== 'undefined' && CSS.supports && CSS.supports('selector(:user-invalid)');

  const linkError = (el, shown) => {
    const errorId = el.dataset?.error;
    if (!errorId) return;
    const ids = (el.getAttribute('aria-describedby') || '')
      .split(/\s+/)
      .filter((id) => id && id !== errorId);
    if (shown) ids.push(errorId);
    if (ids.length) el.setAttribute('aria-describedby', ids.join(' '));
    else el.removeAttribute('aria-describedby');
  };

  const spokenText = (node) => {
    const copy = node.cloneNode(true);
    copy.querySelectorAll('[aria-hidden="true"]').forEach((n) => n.remove());
    copy.querySelectorAll('[role="img"][aria-label]').forEach((n) => n.replaceWith(`${n.getAttribute('aria-label')}: `));
    return copy.textContent.replace(/\s+/g, ' ').trim();
  };

  const announceError = (el) => {
    const error = document.getElementById(el.dataset.error);
    if (!error) return;
    const label = el.labels?.[0] ? `${spokenText(el.labels[0])}: ` : '';
    clearTimeout(announceTimer);
    announcer.textContent = '';
    announcedField = el;
    announceTimer = setTimeout(() => {
      announcer.textContent = label + spokenText(error);
    }, 500);
  };

  const isFieldUserInvalid = (el) => {
    if (supportsUserInvalid) {
      return el.matches(':user-invalid') || el.classList.contains('user-invalid-fallback');
    }
    return el.classList.contains('user-invalid-fallback');
  };

  const syncAria = (el, announce = false) => {
    if (!el.matches?.('input, select, textarea') || el.type === 'checkbox') return;
    const invalid = isFieldUserInvalid(el);
    if (invalid) {
      if (announce && !announced.has(el)) {
        announceError(el);
        announced.add(el);
      }
      el.setAttribute('aria-invalid', 'true');
      linkError(el, true);
      flagged.add(el);
    } else if (flagged.has(el) || el.getAttribute('aria-invalid') !== 'true') {
      el.setAttribute('aria-invalid', 'false');
      linkError(el, false);
      flagged.delete(el);
      announced.delete(el);
      if (announcedField === el) {
        clearTimeout(announceTimer);
        announcer.textContent = '';
      }
    }
  };

  const initValidationListeners = () => {
    document.querySelectorAll('input, select, textarea').forEach((el) => {
      if (el.type !== 'checkbox') syncAria(el);
    });

    document.addEventListener(
      'blur',
      (e) => {
        const el = e.target;
        if (!el.checkValidity || el.type === 'checkbox') return;
        const ds = dirtyState.get(el) || { hasInteracted: false, hasBlurred: false };
        ds.hasBlurred = true;
        dirtyState.set(el, ds);
        if (!supportsUserInvalid && ds.hasInteracted) {
          el.classList.toggle('user-invalid-fallback', !el.validity.valid);
          el.classList.toggle('user-valid-fallback', el.validity.valid);
        }
        syncAria(el, true);
      },
      true
    );

    document.addEventListener('input', (e) => {
      const el = e.target;
      if (!el.checkValidity || el.type === 'checkbox') return;
      el.setCustomValidity('');
      const ds = dirtyState.get(el) || { hasInteracted: false, hasBlurred: false };
      ds.hasInteracted = true;
      dirtyState.set(el, ds);
      if (!supportsUserInvalid && ds.hasBlurred) {
        el.classList.toggle('user-invalid-fallback', !el.validity.valid);
        el.classList.toggle('user-valid-fallback', el.validity.valid);
      }
      el.classList.remove('user-invalid-fallback');
      if (el.hasAttribute('aria-invalid')) syncAria(el);
    });

    document.addEventListener(
      'invalid',
      (e) => {
        const el = e.target;
        if (el.type === 'checkbox') return;
        announced.add(el);
        dirtyState.set(el, { hasInteracted: true, hasBlurred: true });
        if (!supportsUserInvalid) {
          el.classList.add('user-invalid-fallback');
          el.classList.remove('user-valid-fallback');
        }
        syncAria(el);
      },
      true
    );
  };

  // --- DOM References ---
  const steps = {
    1: document.getElementById('step-1'),
    2: document.getElementById('step-2'),
    3: document.getElementById('step-3'),
    success: document.getElementById('step-success'),
  };

  const progressItems = document.querySelectorAll('[data-step-indicator]');

  const page1Form = document.getElementById('page1-form');
  const page1Alert = document.getElementById('page1-alert');
  const page1SubmitBtn = document.getElementById('page1-submit-btn');
  const sameAsCurrent = document.getElementById('sameAsCurrent');
  const currentAddressInput = document.getElementById('currentAddress');
  const permanentAddressInput = document.getElementById('permanentAddress');
  const contactInput = document.getElementById('contact');
  const aadharInput = document.getElementById('aadharNo');
  const panInput = document.getElementById('panCard');

  const page2Form = document.getElementById('page2-form');
  const page2Alert = document.getElementById('page2-alert');
  const page2SubmitBtn = document.getElementById('page2-submit-btn');
  const p2AppId = document.getElementById('p2-app-id');
  const backToPage1Btn = document.getElementById('back-to-page1-btn');
  const clearPage2Btn = document.getElementById('clear-page2-btn');
  const upiInput = document.getElementById('upiScreenshot');
  const dropzone = document.getElementById('upload-dropzone');
  const dropzoneDefault = document.getElementById('dropzone-default');
  const filePreview = document.getElementById('file-preview');
  const fileThumb = document.getElementById('file-thumb');
  const fileNameEl = document.getElementById('file-name');
  const fileSizeEl = document.getElementById('file-size');
  const errUpi = document.getElementById('err-upiScreenshot');
  const chooseFileBtn = document.getElementById('choose-file-btn');
  const changeFileBtn = document.getElementById('change-file-btn');
  const removeFileBtn = document.getElementById('remove-file-btn');
  const uniqueIdInput = document.getElementById('uniqueId');

  const page3Form = document.getElementById('page3-form');
  const page3Alert = document.getElementById('page3-alert');
  const page3SubmitBtn = document.getElementById('page3-submit-btn');
  const p3StatusBanner = document.getElementById('p3-status-banner');
  const p3StatusTitle = document.getElementById('p3-status-title');
  const p3StatusDesc = document.getElementById('p3-status-desc');
  const p3Email = document.getElementById('p3-email');
  const p3AppId = document.getElementById('p3-app-id');
  const refreshStatusBtn = document.getElementById('refresh-status-btn');
  const p3RejectedActions = document.getElementById('p3-rejected-actions');
  const p3RejectedReason = document.getElementById('p3-rejected-reason');
  const reuploadPaymentBtn = document.getElementById('reupload-payment-btn');

  const otpInput = document.getElementById('verificationCode');
  const otpSlots = document.querySelectorAll('.otp-slot');
  const errOtp = document.getElementById('err-verificationCode');
  const candidateSignatureInput = document.getElementById('candidateSignature');
  const consentAcceptedCheckbox = document.getElementById('consentAccepted');
  const errConsentAccepted = document.getElementById('err-consentAccepted');

  const printReceiptBtn = document.getElementById('print-receipt-btn');
  const newFormBtn = document.getElementById('new-form-btn');

  // --- Utilities ---
  const showAlert = (el, message) => {
    el.textContent = message;
    el.hidden = false;
  };

  const hideAlert = (el) => {
    el.textContent = '';
    el.hidden = true;
  };

  const saveLocalState = () => {
    const payload = {
      applicationId: state.applicationId,
      currentStep: state.currentStep,
    };
    localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
    if (state.applicationId) {
      const url = new URL(window.location.href);
      url.searchParams.set('app', state.applicationId);
      window.history.replaceState({}, '', url.toString());
    }
  };

  const clearLocalState = () => {
    localStorage.removeItem(STORAGE_KEY);
    const url = new URL(window.location.href);
    url.searchParams.delete('app');
    window.history.replaceState({}, '', url.toString());
  };

  const stopPolling = () => {
    if (state.pollTimer) {
      clearInterval(state.pollTimer);
      state.pollTimer = null;
    }
  };

  const updateProgressUI = (stepKey) => {
    const numStep = stepKey === 'success' ? 4 : Number(stepKey);
    progressItems.forEach((item) => {
      const idx = Number(item.dataset.stepIndicator);
      item.classList.remove('is-active', 'is-done');
      item.removeAttribute('aria-current');
      if (idx < numStep) {
        item.classList.add('is-done');
      } else if (idx === numStep) {
        item.classList.add('is-active');
        item.setAttribute('aria-current', 'step');
      }
    });
  };

  const goToStep = (stepKey, { focusHeading = true } = {}) => {
    state.currentStep = stepKey;
    saveLocalState();

    Object.entries(steps).forEach(([key, section]) => {
      const active = String(key) === String(stepKey);
      section.hidden = !active;
      section.inert = !active;
    });

    updateProgressUI(stepKey);

    if (String(stepKey) === '3') {
      startStatusPolling();
    } else {
      stopPolling();
    }

    if (focusHeading) {
      const activeSection = steps[stepKey];
      const heading = activeSection?.querySelector('h1[tabindex="-1"]');
      heading?.focus({ preventScroll: false });
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  };

  // --- Header Dropdown Menus ---
  document.querySelectorAll('.icon-menu-btn').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const menuId = btn.getAttribute('aria-controls');
      const menu = document.getElementById(menuId);
      const isOpen = !menu.hidden;
      document.querySelectorAll('.header-dropdown').forEach((m) => (m.hidden = true));
      document.querySelectorAll('.icon-menu-btn').forEach((b) => b.setAttribute('aria-expanded', 'false'));
      if (!isOpen) {
        menu.hidden = false;
        btn.setAttribute('aria-expanded', 'true');
      }
    });
  });

  document.addEventListener('click', () => {
    document.querySelectorAll('.header-dropdown').forEach((m) => (m.hidden = true));
    document.querySelectorAll('.icon-menu-btn').forEach((b) => b.setAttribute('aria-expanded', 'false'));
  });

  const resetEntireForm = () => {
    stopPolling();
    state.applicationId = null;
    state.application = null;
    clearLocalState();
    page1Form.reset();
    page2Form.reset();
    page3Form.reset();
    clearFileSelection();
    uniqueIdInput.value = 'YUNI2511';
    syncOtpBoxes();
    hideAlert(page1Alert);
    hideAlert(page2Alert);
    hideAlert(page3Alert);
    document.querySelectorAll('input').forEach((el) => {
      el.classList.remove('user-invalid-fallback', 'user-valid-fallback');
      if (el.type !== 'checkbox') syncAria(el);
    });
    goToStep(1);
  };

  document.querySelectorAll('.menu-reset-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      if (confirm('Start a fresh admission form? Current unsaved progress will be cleared.')) {
        resetEntireForm();
      }
    });
  });

  // --- Page 1 Logic ---
  const syncPermanentAddress = () => {
    if (sameAsCurrent.checked) {
      permanentAddressInput.value = currentAddressInput.value;
      permanentAddressInput.readOnly = true;
      permanentAddressInput.classList.remove('user-invalid-fallback');
      syncAria(permanentAddressInput);
    } else {
      permanentAddressInput.readOnly = false;
    }
  };

  sameAsCurrent.addEventListener('change', syncPermanentAddress);
  currentAddressInput.addEventListener('input', () => {
    if (sameAsCurrent.checked) {
      permanentAddressInput.value = currentAddressInput.value;
    }
  });

  // Keep numeric fields digits-only and PAN uppercase cleanly
  [contactInput, aadharInput].forEach((el) => {
    el.addEventListener('input', () => {
      const digits = el.value.replace(/\D/g, '');
      if (el.value !== digits) el.value = digits;
    });
  });

  panInput.addEventListener('input', () => {
    const upper = panInput.value.toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (panInput.value !== upper) panInput.value = upper;
  });

  page1Form.addEventListener('submit', async (e) => {
    e.preventDefault();
    hideAlert(page1Alert);

    if (!page1Form.checkValidity()) {
      const firstInvalid = page1Form.querySelector(':invalid');
      firstInvalid?.focus();
      return;
    }

    const payload = {
      nameAsPerAadhar: page1Form.nameAsPerAadhar.value.trim(),
      father: page1Form.father.value.trim(),
      mother: page1Form.mother.value.trim(),
      contact: page1Form.contact.value.trim(),
      email: page1Form.email.value.trim(),
      currentAddress: page1Form.currentAddress.value.trim(),
      permanentAddress: page1Form.permanentAddress.value.trim(),
      aadharNo: page1Form.aadharNo.value.trim(),
      panCard: page1Form.panCard.value.trim().toUpperCase(),
    };

    page1SubmitBtn.disabled = true;
    try {
      const isUpdate = Boolean(state.applicationId);
      const url = isUpdate ? `/api/applications/${encodeURIComponent(state.applicationId)}` : '/api/applications';
      const method = isUpdate ? 'PUT' : 'POST';

      const res = await fetch(url, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json();

      if (!res.ok) {
        if (data.errors) {
          const firstFieldName = Object.keys(data.errors)[0];
          const fieldEl = page1Form.elements[firstFieldName];
          if (fieldEl) {
            fieldEl.setCustomValidity(data.errors[firstFieldName]);
            fieldEl.classList.add('user-invalid-fallback');
            syncAria(fieldEl, true);
            fieldEl.focus();
          }
        }
        showAlert(page1Alert, data.error || 'Please verify your details.');
        return;
      }

      state.application = data.application;
      state.applicationId = data.application.id;
      p2AppId.textContent = state.applicationId;
      goToStep(2);
    } catch {
      showAlert(page1Alert, 'Network error. Please make sure the server is running and try again.');
    } finally {
      page1SubmitBtn.disabled = false;
    }
  });

  // --- Page 2 Logic (UPI Screenshot + Payment + UNIQE ID) ---
  let selectedFile = null;

  function formatBytes(bytes) {
    if (!bytes) return '';
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  }

  function clearFileSelection() {
    selectedFile = null;
    upiInput.value = '';
    fileThumb.hidden = true;
    fileThumb.removeAttribute('src');
    filePreview.hidden = true;
    dropzoneDefault.hidden = false;
    errUpi.classList.remove('is-visible');
  }

  function handleSelectedFile(file) {
    errUpi.classList.remove('is-visible');
    hideAlert(page2Alert);
    if (!file) return;

    const validTypes = ['image/jpeg', 'image/jpg', 'image/png', 'application/pdf'];
    const validExt = /\.(jpg|jpeg|png|pdf)$/i.test(file.name);
    if (!validTypes.includes(file.type) && !validExt) {
      errUpi.classList.add('is-visible');
      showAlert(page2Alert, 'Only PDF, JPG, or PNG files are allowed.');
      return;
    }
    if (file.size > 10 * 1024 * 1024) {
      errUpi.classList.add('is-visible');
      showAlert(page2Alert, 'File size must be 10 MB or less.');
      return;
    }

    selectedFile = file;
    fileNameEl.textContent = file.name;
    fileSizeEl.textContent = formatBytes(file.size);
    dropzoneDefault.hidden = true;
    filePreview.hidden = false;

    if (file.type.startsWith('image/')) {
      const reader = new FileReader();
      reader.onload = (ev) => {
        fileThumb.src = ev.target.result;
        fileThumb.hidden = false;
      };
      reader.readAsDataURL(file);
    } else {
      fileThumb.hidden = true;
      fileThumb.removeAttribute('src');
    }
  }

  chooseFileBtn.addEventListener('click', () => upiInput.click());
  changeFileBtn.addEventListener('click', () => upiInput.click());
  removeFileBtn.addEventListener('click', clearFileSelection);

  upiInput.addEventListener('change', () => {
    if (upiInput.files?.[0]) {
      handleSelectedFile(upiInput.files[0]);
    }
  });

  ['dragenter', 'dragover'].forEach((evt) => {
    dropzone.addEventListener(evt, (e) => {
      e.preventDefault();
      dropzone.classList.add('is-dragover');
    });
  });

  ['dragleave', 'drop'].forEach((evt) => {
    dropzone.addEventListener(evt, (e) => {
      e.preventDefault();
      dropzone.classList.remove('is-dragover');
    });
  });

  dropzone.addEventListener('drop', (e) => {
    const file = e.dataTransfer?.files?.[0];
    if (file) {
      handleSelectedFile(file);
    }
  });

  backToPage1Btn.addEventListener('click', () => {
    goToStep(1);
  });

  clearPage2Btn.addEventListener('click', () => {
    clearFileSelection();
    uniqueIdInput.value = 'YUNI2511';
    hideAlert(page2Alert);
  });

  page2Form.addEventListener('submit', async (e) => {
    e.preventDefault();
    hideAlert(page2Alert);
    errUpi.classList.remove('is-visible');

    if (!state.applicationId) {
      showAlert(page2Alert, 'Session missing. Please submit Page 1 details first.');
      goToStep(1);
      return;
    }

    const hasExistingUpload = Boolean(state.application?.upiScreenshot);
    if (!selectedFile && !hasExistingUpload) {
      errUpi.classList.add('is-visible');
      chooseFileBtn.focus();
      return;
    }

    if (!page2Form.checkValidity()) {
      page2Form.querySelector(':invalid')?.focus();
      return;
    }

    const formData = new FormData();
    if (selectedFile) {
      formData.append('upiScreenshot', selectedFile);
    }
    formData.append('paymentAmount', page2Form.paymentAmount.value.trim());
    formData.append('uniqueId', uniqueIdInput.value.trim().toUpperCase());

    page2SubmitBtn.disabled = true;
    page2SubmitBtn.textContent = 'Submitting...';
    try {
      const res = await fetch(`/api/applications/${encodeURIComponent(state.applicationId)}/payment`, {
        method: 'POST',
        body: formData,
      });
      const data = await res.json();

      if (!res.ok) {
        showAlert(page2Alert, data.error || 'Could not submit payment details.');
        return;
      }

      state.application = data.application;
      renderPage3Status(data.application);
      goToStep(3);
    } catch {
      showAlert(page2Alert, 'Network error while uploading payment screenshot. Please try again.');
    } finally {
      page2SubmitBtn.disabled = false;
      page2SubmitBtn.textContent = 'Submit Form';
    }
  });

  // --- Page 3 Logic (OTP Verification) ---
  function syncOtpBoxes() {
    const val = otpInput.value.replace(/\D/g, '').slice(0, 4);
    if (otpInput.value !== val) otpInput.value = val;

    const isFocused = document.activeElement === otpInput;
    const activeIndex = Math.min(val.length, 3);

    otpSlots.forEach((slot, idx) => {
      slot.textContent = val[idx] || '';
      slot.classList.toggle('is-active', isFocused && idx === activeIndex);
    });
  }

  otpInput.addEventListener('input', () => {
    errOtp.classList.remove('is-visible');
    syncOtpBoxes();
  });
  otpInput.addEventListener('focus', syncOtpBoxes);
  otpInput.addEventListener('blur', syncOtpBoxes);

  function formatTodayDate() {
    return new Date().toLocaleDateString('en-IN', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
    });
  }

  function renderPage3Status(app) {
    if (!app) return;
    p3AppId.textContent = app.id;
    p3Email.textContent = app.email;

    document.getElementById('decl-p3-name').textContent = app.nameAsPerAadhar || '—';
    document.getElementById('decl-p3-mobile').textContent = app.contact || '—';
    document.getElementById('decl-p3-fees').textContent = `₹${app.paymentAmount || '2000'}`;
    document.getElementById('decl-p3-date').textContent = app.consentDate || formatTodayDate();
    if (!candidateSignatureInput.value && app.nameAsPerAadhar) {
      candidateSignatureInput.value = app.nameAsPerAadhar;
    }

    p3StatusBanner.classList.remove('status-banner--waiting', 'status-banner--approved', 'status-banner--rejected');
    p3RejectedActions.hidden = true;

    if (app.status === 'code_sent') {
      p3StatusBanner.classList.add('status-banner--approved');
      p3StatusTitle.textContent = 'Approved! Verification Code Sent';
      p3StatusDesc.innerHTML = `Admin has approved your payment and sent the 4-digit Verification Code to <strong>${escapeText(app.email)}</strong>.`;
    } else if (app.status === 'rejected') {
      p3StatusBanner.classList.add('status-banner--rejected');
      p3StatusTitle.textContent = 'Payment Verification Issue';
      p3StatusDesc.textContent = 'Admin requested a clearer UPI payment screenshot.';
      p3RejectedReason.textContent = app.rejectionReason || 'Please re-upload your UPI payment screenshot.';
      p3RejectedActions.hidden = false;
    } else if (app.status === 'verified_submitted') {
      renderSuccessScreen(app);
      goToStep('success');
    } else {
      p3StatusBanner.classList.add('status-banner--waiting');
      p3StatusTitle.textContent = 'Waiting for Admin Approval';
      if (app.smtpConfigured === false) {
        p3StatusDesc.innerHTML = `Demo Mode: Gmail SMTP password (<code>SMTP_PASS</code>) is not set in <code>.env</code>, so no real email was sent. Check your server terminal for the Admin Approve link, or configure <code>SMTP_PASS</code> to send emails to Admin and <strong>${escapeText(app.email)}</strong>.`;
      } else {
        p3StatusDesc.innerHTML = `Admin received your payment mail. Once Admin approves, your Verification Code will be sent to <strong>${escapeText(app.email)}</strong>.`;
      }
    }
  }

  function escapeText(str) {
    const div = document.createElement('div');
    div.textContent = str ?? '';
    return div.innerHTML;
  }

  async function refreshStatus() {
    if (!state.applicationId) return;
    try {
      const res = await fetch(`/api/applications/${encodeURIComponent(state.applicationId)}/status`);
      if (!res.ok) return;
      const data = await res.json();
      state.application = data.application;
      renderPage3Status(data.application);
    } catch {
      // ignore transient poll errors
    }
  }

  function startStatusPolling() {
    stopPolling();
    refreshStatus();
    state.pollTimer = setInterval(refreshStatus, 5000);
  }

  refreshStatusBtn.addEventListener('click', refreshStatus);

  reuploadPaymentBtn.addEventListener('click', () => {
    goToStep(2);
  });

  consentAcceptedCheckbox.addEventListener('change', () => {
    if (consentAcceptedCheckbox.checked) {
      errConsentAccepted.classList.remove('is-visible');
    }
  });

  page3Form.addEventListener('submit', async (e) => {
    e.preventDefault();
    hideAlert(page3Alert);
    errOtp.classList.remove('is-visible');
    errConsentAccepted.classList.remove('is-visible');

    const code = otpInput.value.replace(/\D/g, '').trim();
    if (!/^\d{4}$/.test(code)) {
      errOtp.classList.add('is-visible');
      otpInput.classList.add('user-invalid-fallback');
      syncAria(otpInput, true);
      otpInput.focus();
      return;
    }

    const candidateSignature = candidateSignatureInput.value.trim();
    if (candidateSignature.length < 2) {
      candidateSignatureInput.classList.add('user-invalid-fallback');
      syncAria(candidateSignatureInput, true);
      candidateSignatureInput.focus();
      return;
    }

    if (!consentAcceptedCheckbox.checked) {
      errConsentAccepted.classList.add('is-visible');
      consentAcceptedCheckbox.focus();
      return;
    }

    page3SubmitBtn.disabled = true;
    page3SubmitBtn.textContent = 'Verifying...';
    try {
      const res = await fetch(`/api/applications/${encodeURIComponent(state.applicationId)}/verify`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          code,
          candidateSignature,
          consentAccepted: true,
        }),
      });
      const data = await res.json();

      if (!res.ok) {
        showAlert(page3Alert, data.error || 'Verification failed.');
        otpInput.focus();
        return;
      }

      state.application = data.application;
      renderSuccessScreen(data.application);
      goToStep('success');
    } catch {
      showAlert(page3Alert, 'Network error during verification. Please try again.');
    } finally {
      page3SubmitBtn.disabled = false;
      page3SubmitBtn.textContent = 'Verify and Submit';
    }
  });

  // --- Success Screen ---
  function renderSuccessScreen(app) {
    document.getElementById('rec-id').textContent = app.id;
    document.getElementById('rec-name').textContent = app.nameAsPerAadhar;
    document.getElementById('rec-email').textContent = app.email;
    document.getElementById('rec-payment').textContent = `₹${app.paymentAmount || '2000'}`;
    document.getElementById('rec-unique').textContent = app.uniqueId || 'YUNI2511';

    document.getElementById('rec-decl-name').textContent = app.nameAsPerAadhar || '—';
    document.getElementById('rec-decl-mobile').textContent = app.contact || '—';
    document.getElementById('rec-decl-fees').textContent = `₹${app.paymentAmount || '2000'}`;
    document.getElementById('rec-decl-date').textContent = app.consentDate || formatTodayDate();
    document.getElementById('rec-decl-signature').textContent = app.candidateSignature || app.nameAsPerAadhar || '—';
  }

  printReceiptBtn.addEventListener('click', () => window.print());
  newFormBtn.addEventListener('click', resetEntireForm);

  // --- Resume existing session on load ---
  async function restoreSession() {
    initValidationListeners();
    syncOtpBoxes();

    const params = new URLSearchParams(window.location.search);
    const urlAppId = params.get('app');
    let saved = null;
    try {
      saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null');
    } catch {
      saved = null;
    }

    const appId = urlAppId || saved?.applicationId;
    if (!appId) {
      goToStep(1, { focusHeading: false });
      return;
    }

    try {
      const res = await fetch(`/api/applications/${encodeURIComponent(appId)}`);
      if (!res.ok) {
        clearLocalState();
        goToStep(1, { focusHeading: false });
        return;
      }
      const { application } = await res.json();
      state.applicationId = application.id;
      state.application = application;

      // Hydrate Page 1
      page1Form.nameAsPerAadhar.value = application.nameAsPerAadhar || '';
      page1Form.father.value = application.father || '';
      page1Form.mother.value = application.mother || '';
      page1Form.contact.value = application.contact || '';
      page1Form.email.value = application.email || '';
      page1Form.currentAddress.value = application.currentAddress || '';
      page1Form.permanentAddress.value = application.permanentAddress || '';
      page1Form.aadharNo.value = application.aadharNo || '';
      page1Form.panCard.value = application.panCard || '';

      p2AppId.textContent = application.id;
      uniqueIdInput.value = application.uniqueId || 'YUNI2511';

      if (application.upiScreenshot) {
        fileNameEl.textContent = application.upiScreenshot.originalName;
        fileSizeEl.textContent = formatBytes(application.upiScreenshot.size);
        dropzoneDefault.hidden = true;
        filePreview.hidden = false;
      }

      if (application.status === 'verified_submitted') {
        renderSuccessScreen(application);
        goToStep('success', { focusHeading: false });
      } else if (
        application.status === 'pending_approval' ||
        application.status === 'code_sent' ||
        application.status === 'rejected'
      ) {
        renderPage3Status(application);
        goToStep(3, { focusHeading: false });
      } else {
        const targetStep = saved?.currentStep === 2 ? 2 : 2;
        goToStep(targetStep, { focusHeading: false });
      }
    } catch {
      goToStep(1, { focusHeading: false });
    }
  }

  restoreSession();
})();
