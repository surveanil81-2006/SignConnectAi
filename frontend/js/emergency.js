/**
 * emergency.js
 * Authenticated Stitch Emergency Assistance controller for SignConnect AI.
 *
 * Security & Honesty Guarantees:
 * - Contacts are loaded/saved strictly for the authenticated user via MySQL APIs.
 * - Never dials 112 or sends messages automatically.
 * - Requires explicit user confirmation in #sos-confirm-modal before revealing
 *   the manual tel:112 action and flashcard helper.
 */

(function () {
  'use strict';

  var TOKEN_STORAGE_KEY = 'signconnect_auth_token';
  var synthesisSupported =
    'speechSynthesis' in window && typeof window.SpeechSynthesisUtterance !== 'undefined';

  var state = {
    user: null,
    contacts: [],
    selectedPhrase:
      'I am Deaf / Hard of Hearing. Please communicate with me using text or Indian Sign Language.',
    editingContactId: null,
    deletingContactId: null,
    lastFocusedElement: null
  };

  var els = {};

  function getApiBaseUrl() {
    if (typeof window.getSignConnectApiBaseUrl === 'function') {
      return window.getSignConnectApiBaseUrl();
    }
    if (window.location.protocol.indexOf('http') === 0 && window.location.port === '5001') {
      return '';
    }
    return 'http://127.0.0.1:5001';
  }

  function getAuthToken() {
    try {
      return (
        localStorage.getItem(TOKEN_STORAGE_KEY) ||
        sessionStorage.getItem(TOKEN_STORAGE_KEY) ||
        ''
      );
    } catch (err) {
      return '';
    }
  }

  function cacheElements() {
    els.alertBanner = document.getElementById('emergency-alert');
    els.alertTitle = document.getElementById('emergency-alert-title');
    els.alertMessage = document.getElementById('emergency-alert-message');

    els.activateSosBtn = document.getElementById('activate-sos-btn');
    els.sosConfirmedPanel = document.getElementById('sos-confirmed-panel');
    els.sosOpenFlashcardBtn = document.getElementById('sos-open-flashcard-btn');

    els.sosConfirmModal = document.getElementById('sos-confirm-modal');
    els.sosModalCloseBtn = document.getElementById('sos-modal-close-btn');
    els.sosContinueBtn = document.getElementById('sos-continue-btn');
    els.sosCancelBtn = document.getElementById('sos-cancel-btn');

    els.contactsCountBadge = document.getElementById('contacts-count-badge');
    els.addContactBtn = document.getElementById('add-contact-btn');
    els.emptyAddContactBtn = document.getElementById('empty-add-contact-btn');
    els.contactsGrid = document.getElementById('emergency-contacts-grid');
    els.contactsEmptyState = document.getElementById('contacts-empty-state');

    els.contactFormModal = document.getElementById('contact-form-modal');
    els.contactModalTitle = document.getElementById('contact-modal-title');
    els.contactModalCloseBtn = document.getElementById('contact-modal-close-btn');
    els.contactModalForm = document.getElementById('contact-modal-form');
    els.contactNameInput = document.getElementById('contact-name-input');
    els.contactRelInput = document.getElementById('contact-relationship-input');
    els.contactPhoneInput = document.getElementById('contact-phone-input');
    els.contactFormError = document.getElementById('contact-form-error');
    els.contactSaveBtn = document.getElementById('contact-save-btn');
    els.contactCancelBtn = document.getElementById('contact-cancel-btn');

    els.contactDeleteModal = document.getElementById('contact-delete-modal');
    els.contactDeleteCloseBtn = document.getElementById('contact-delete-close-btn');
    els.contactDeleteMessage = document.getElementById('contact-delete-message');
    els.contactDeleteConfirmBtn = document.getElementById('contact-delete-confirm-btn');
    els.contactDeleteCancelBtn = document.getElementById('contact-delete-cancel-btn');

    els.phrasesList = document.getElementById('quick-phrases-list');
    els.flashcardPreview = document.getElementById('visual-flashcard-preview');
    els.flashcardPhraseText = document.getElementById('flashcard-phrase-text');
    els.flashcardUserName = document.getElementById('flashcard-user-name');
    els.flashcardPrimaryContact = document.getElementById('flashcard-primary-contact');
    els.showResponderBtn = document.getElementById('show-responder-btn');
    els.flashcardSpeakBtn = document.getElementById('flashcard-speak-btn');
    els.flashcardCopyBtn = document.getElementById('flashcard-copy-btn');

    els.presentationOverlay = document.getElementById('flashcard-presentation-overlay');
    els.exitPresentationBtn = document.getElementById('exit-presentation-btn');
    els.presentationPhraseText = document.getElementById('presentation-phrase-text');
    els.presentationUserName = document.getElementById('presentation-user-name');
    els.presentationPrimaryContact = document.getElementById('presentation-primary-contact');
    els.presentationSpeakBtn = document.getElementById('presentation-speak-btn');
    els.presentationCopyBtn = document.getElementById('presentation-copy-btn');

    els.toast = document.getElementById('visual-toast');
    els.toastMsg = document.getElementById('visual-toast-message');
  }

  function showToast(message) {
    if (window.SignConnectApp && typeof window.SignConnectApp.showToast === 'function') {
      window.SignConnectApp.showToast(message);
      return;
    }
    if (!els.toast || !els.toastMsg) return;
    els.toastMsg.textContent = message;
    els.toast.classList.add('is-visible');
    window.clearTimeout(els.toast._hideTimer);
    els.toast._hideTimer = window.setTimeout(function () {
      els.toast.classList.remove('is-visible');
    }, 3000);
  }

  function setAlert(title, message) {
    if (!els.alertBanner || !els.alertTitle || !els.alertMessage) return;
    if (!message) {
      els.alertBanner.hidden = true;
      return;
    }
    els.alertTitle.textContent = title || 'Emergency Notice';
    els.alertMessage.textContent = message;
    els.alertBanner.hidden = false;
  }

  function redirectUnauthenticated() {
    try {
      localStorage.removeItem(TOKEN_STORAGE_KEY);
      sessionStorage.removeItem(TOKEN_STORAGE_KEY);
    } catch (err) {
      // ignore storage errors
    }
    window.location.replace('login.html?auth=required');
  }

  async function apiFetch(path, options) {
    var token = getAuthToken();
    if (!token) {
      redirectUnauthenticated();
      throw new Error('Authentication required.');
    }

    var opts = options || {};
    var headers = Object.assign(
      {
        Authorization: 'Bearer ' + token,
        Accept: 'application/json'
      },
      opts.headers || {}
    );

    var response = await fetch(getApiBaseUrl() + path, {
      method: opts.method || 'GET',
      headers: headers,
      body: opts.body
    });

    var payload = await response.json().catch(function () {
      return {};
    });

    if (response.status === 401) {
      redirectUnauthenticated();
      throw new Error(payload.error || 'Session expired.');
    }

    if (!response.ok || payload.success === false) {
      throw new Error(payload.error || 'Request failed (' + response.status + ').');
    }

    return payload;
  }

  function getInitials(name) {
    var parts = String(name || 'EC').trim().split(/\s+/).filter(Boolean);
    if (!parts.length) return 'EC';
    if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
    return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
  }

  function sanitizeTelHref(phone) {
    var cleaned = String(phone || '').replace(/[^0-9+*#]/g, '');
    return cleaned ? 'tel:' + cleaned : 'tel:112';
  }

  function syncFlashcardDisplay() {
    var userName =
      (state.user && state.user.full_name) ||
      (document.getElementById('topbar-user-name')
        ? document.getElementById('topbar-user-name').textContent
        : '') ||
      'SignConnect User';

    var primarySummary = 'Not added yet';
    if (state.contacts.length > 0) {
      var first = state.contacts[0];
      primarySummary = first.contact_name + ' (' + first.relationship + ') • ' + first.contact_phone;
    }

    if (els.flashcardPhraseText) {
      els.flashcardPhraseText.textContent = state.selectedPhrase;
    }
    if (els.flashcardUserName) {
      els.flashcardUserName.textContent = userName;
    }
    if (els.flashcardPrimaryContact) {
      els.flashcardPrimaryContact.textContent = primarySummary;
    }

    if (els.presentationPhraseText) {
      els.presentationPhraseText.textContent = state.selectedPhrase;
    }
    if (els.presentationUserName) {
      els.presentationUserName.textContent = userName;
    }
    if (els.presentationPrimaryContact) {
      els.presentationPrimaryContact.textContent = primarySummary;
    }
  }

  function renderContacts() {
    if (!els.contactsGrid || !els.contactsEmptyState || !els.contactsCountBadge) return;

    var count = state.contacts.length;
    els.contactsCountBadge.textContent = count === 1 ? '1 Contact' : count + ' Contacts';
    els.contactsGrid.innerHTML = '';

    if (count === 0) {
      els.contactsGrid.hidden = true;
      els.contactsEmptyState.hidden = false;
      syncFlashcardDisplay();
      return;
    }

    els.contactsGrid.hidden = false;
    els.contactsEmptyState.hidden = true;

    state.contacts.forEach(function (contact) {
      var card = document.createElement('article');
      card.className = 'stitch-contact-card';
      card.setAttribute('data-contact-id', contact.id);

      var top = document.createElement('div');
      top.className = 'stitch-contact-card-top';

      var avatar = document.createElement('span');
      avatar.className = 'stitch-contact-avatar';
      avatar.setAttribute('aria-hidden', 'true');
      avatar.textContent = getInitials(contact.contact_name);

      var info = document.createElement('div');
      info.className = 'stitch-contact-info';

      var nameEl = document.createElement('h3');
      nameEl.textContent = contact.contact_name;

      var relEl = document.createElement('span');
      relEl.className = 'stitch-contact-rel';
      relEl.textContent = contact.relationship;

      info.appendChild(nameEl);
      info.appendChild(relEl);
      top.appendChild(avatar);
      top.appendChild(info);

      var phoneEl = document.createElement('p');
      phoneEl.className = 'stitch-contact-phone';
      phoneEl.textContent = contact.contact_phone;

      var actions = document.createElement('div');
      actions.className = 'stitch-contact-actions';

      var callLink = document.createElement('a');
      callLink.className = 'stitch-contact-call-btn';
      callLink.href = sanitizeTelHref(contact.contact_phone);
      callLink.setAttribute('aria-label', 'Call ' + contact.contact_name);
      callLink.textContent = 'Call';

      var editBtn = document.createElement('button');
      editBtn.type = 'button';
      editBtn.className = 'btn stitch-btn-soft btn-sm';
      editBtn.setAttribute('data-contact-action', 'edit');
      editBtn.setAttribute('data-contact-id', contact.id);
      editBtn.textContent = 'Edit';

      var deleteBtn = document.createElement('button');
      deleteBtn.type = 'button';
      deleteBtn.className = 'btn stitch-btn-danger btn-sm';
      deleteBtn.setAttribute('data-contact-action', 'delete');
      deleteBtn.setAttribute('data-contact-id', contact.id);
      deleteBtn.textContent = 'Delete';

      actions.appendChild(callLink);
      actions.appendChild(editBtn);
      actions.appendChild(deleteBtn);

      card.appendChild(top);
      card.appendChild(phoneEl);
      card.appendChild(actions);
      els.contactsGrid.appendChild(card);
    });

    syncFlashcardDisplay();
  }

  function buildFullFlashcardText() {
    var userName = (state.user && state.user.full_name) || 'SignConnect User';
    var parts = [state.selectedPhrase, 'Name: ' + userName];
    if (state.contacts.length > 0) {
      var first = state.contacts[0];
      parts.push('Emergency Contact: ' + first.contact_name + ' (' + first.relationship + ') - ' + first.contact_phone);
    }
    return parts.join(' | ');
  }

  function speakFlashcard() {
    if (!synthesisSupported) {
      showToast('Speech synthesis is unavailable in this browser.');
      return;
    }
    try {
      window.speechSynthesis.cancel();
      var utterance = new window.SpeechSynthesisUtterance(buildFullFlashcardText());
      utterance.lang = 'en-IN';
      utterance.rate = 0.95;
      window.speechSynthesis.speak(utterance);
      showToast('Speaking emergency flashcard message aloud.');
    } catch (err) {
      showToast('Unable to play audio in this browser.');
    }
  }

  async function copyFlashcard() {
    var text = buildFullFlashcardText();
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(text);
        showToast('Emergency message copied to clipboard.');
        return;
      }
      throw new Error('Clipboard API unavailable');
    } catch (err) {
      showToast('Clipboard copy failed. Copy directly from the flashcard.');
    }
  }

  function openModal(modalEl, focusTarget) {
    if (!modalEl) return;
    state.lastFocusedElement = document.activeElement;
    modalEl.hidden = false;
    if (focusTarget && typeof focusTarget.focus === 'function') {
      focusTarget.focus();
    }
  }

  function closeModal(modalEl) {
    if (!modalEl) return;
    modalEl.hidden = true;
    if (state.lastFocusedElement && typeof state.lastFocusedElement.focus === 'function') {
      state.lastFocusedElement.focus();
    }
    state.lastFocusedElement = null;
  }

  function openAddContactModal() {
    state.editingContactId = null;
    if (els.contactModalTitle) els.contactModalTitle.textContent = 'Add New Contact';
    if (els.contactSaveBtn) els.contactSaveBtn.textContent = 'Save Contact';
    if (els.contactNameInput) els.contactNameInput.value = '';
    if (els.contactRelInput) els.contactRelInput.value = '';
    if (els.contactPhoneInput) els.contactPhoneInput.value = '';
    if (els.contactFormError) {
      els.contactFormError.hidden = true;
      els.contactFormError.textContent = '';
    }
    openModal(els.contactFormModal, els.contactNameInput);
  }

  function openEditContactModal(contactId) {
    var found = state.contacts.find(function (item) {
      return item.id === contactId;
    });
    if (!found) return;
    state.editingContactId = found.id;
    if (els.contactModalTitle) els.contactModalTitle.textContent = 'Edit Emergency Contact';
    if (els.contactSaveBtn) els.contactSaveBtn.textContent = 'Update Contact';
    if (els.contactNameInput) els.contactNameInput.value = found.contact_name;
    if (els.contactRelInput) els.contactRelInput.value = found.relationship;
    if (els.contactPhoneInput) els.contactPhoneInput.value = found.contact_phone;
    if (els.contactFormError) {
      els.contactFormError.hidden = true;
      els.contactFormError.textContent = '';
    }
    openModal(els.contactFormModal, els.contactNameInput);
  }

  function openDeleteContactModal(contactId) {
    var found = state.contacts.find(function (item) {
      return item.id === contactId;
    });
    if (!found) return;
    state.deletingContactId = found.id;
    if (els.contactDeleteMessage) {
      els.contactDeleteMessage.textContent =
        'Remove "' + found.contact_name + '" (' + found.relationship + ') from your saved emergency contacts?';
    }
    openModal(els.contactDeleteModal, els.contactDeleteConfirmBtn);
  }

  function setContactFormError(msg) {
    if (!els.contactFormError) return;
    if (!msg) {
      els.contactFormError.hidden = true;
      els.contactFormError.textContent = '';
      return;
    }
    els.contactFormError.textContent = msg;
    els.contactFormError.hidden = false;
  }

  async function handleSaveContactSubmit(event) {
    event.preventDefault();
    var name = els.contactNameInput ? els.contactNameInput.value.trim() : '';
    var rel = els.contactRelInput ? els.contactRelInput.value.trim() : '';
    var phone = els.contactPhoneInput ? els.contactPhoneInput.value.trim() : '';
    var digits = phone.replace(/\D/g, '');

    if (name.length < 2 || name.length > 120) {
      setContactFormError('Contact name must be between 2 and 120 characters.');
      return;
    }
    if (rel.length < 2 || rel.length > 60) {
      setContactFormError('Relationship must be between 2 and 60 characters.');
      return;
    }
    if (!/^[0-9+\-\s()]{7,32}$/.test(phone) || digits.length < 7 || digits.length > 15) {
      setContactFormError('Enter a valid phone number containing 7 to 15 digits.');
      return;
    }

    setContactFormError('');
    if (els.contactSaveBtn) els.contactSaveBtn.disabled = true;

    try {
      var endpoint = state.editingContactId
        ? '/api/user/emergency-contacts/' + encodeURIComponent(state.editingContactId)
        : '/api/user/emergency-contacts';
      var method = state.editingContactId ? 'PUT' : 'POST';

      var data = await apiFetch(endpoint, {
        method: method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contact_name: name,
          relationship: rel,
          contact_phone: phone
        })
      });

      state.contacts = Array.isArray(data.contacts) ? data.contacts : [];
      renderContacts();
      closeModal(els.contactFormModal);
      showToast(state.editingContactId ? 'Emergency contact updated.' : 'Emergency contact added.');
      state.editingContactId = null;
    } catch (err) {
      setContactFormError(err.message || 'Unable to save emergency contact.');
    } finally {
      if (els.contactSaveBtn) els.contactSaveBtn.disabled = false;
    }
  }

  async function handleConfirmDeleteContact() {
    if (!state.deletingContactId) return;
    if (els.contactDeleteConfirmBtn) els.contactDeleteConfirmBtn.disabled = true;

    try {
      var data = await apiFetch(
        '/api/user/emergency-contacts/' + encodeURIComponent(state.deletingContactId),
        { method: 'DELETE' }
      );
      state.contacts = Array.isArray(data.contacts) ? data.contacts : [];
      renderContacts();
      closeModal(els.contactDeleteModal);
      showToast('Emergency contact removed.');
      state.deletingContactId = null;
    } catch (err) {
      setAlert('Delete Failed', err.message || 'Unable to remove emergency contact.');
      closeModal(els.contactDeleteModal);
    } finally {
      if (els.contactDeleteConfirmBtn) els.contactDeleteConfirmBtn.disabled = false;
    }
  }

  function openPresentationMode() {
    syncFlashcardDisplay();
    openModal(els.presentationOverlay, els.exitPresentationBtn);
  }

  function closePresentationMode() {
    closeModal(els.presentationOverlay);
  }

  function bindEvents() {
    if (els.activateSosBtn) {
      els.activateSosBtn.addEventListener('click', function () {
        openModal(els.sosConfirmModal, els.sosContinueBtn);
      });
    }

    if (els.sosContinueBtn) {
      els.sosContinueBtn.addEventListener('click', function () {
        closeModal(els.sosConfirmModal);
        if (els.sosConfirmedPanel) {
          els.sosConfirmedPanel.hidden = false;
        }
        showToast('Manual 112 dialer link and Emergency Card ready.');
      });
    }

    if (els.sosCancelBtn) {
      els.sosCancelBtn.addEventListener('click', function () {
        closeModal(els.sosConfirmModal);
      });
    }
    if (els.sosModalCloseBtn) {
      els.sosModalCloseBtn.addEventListener('click', function () {
        closeModal(els.sosConfirmModal);
      });
    }

    if (els.sosOpenFlashcardBtn) {
      els.sosOpenFlashcardBtn.addEventListener('click', openPresentationMode);
    }

    if (els.addContactBtn) {
      els.addContactBtn.addEventListener('click', openAddContactModal);
    }
    if (els.emptyAddContactBtn) {
      els.emptyAddContactBtn.addEventListener('click', openAddContactModal);
    }
    if (els.contactModalCloseBtn) {
      els.contactModalCloseBtn.addEventListener('click', function () {
        closeModal(els.contactFormModal);
      });
    }
    if (els.contactCancelBtn) {
      els.contactCancelBtn.addEventListener('click', function () {
        closeModal(els.contactFormModal);
      });
    }
    if (els.contactModalForm) {
      els.contactModalForm.addEventListener('submit', handleSaveContactSubmit);
    }

    if (els.contactsGrid) {
      els.contactsGrid.addEventListener('click', function (event) {
        var btn = event.target.closest('button[data-contact-action]');
        if (!btn) return;
        var action = btn.getAttribute('data-contact-action');
        var id = btn.getAttribute('data-contact-id');
        if (action === 'edit') {
          openEditContactModal(id);
        } else if (action === 'delete') {
          openDeleteContactModal(id);
        }
      });
    }

    if (els.contactDeleteConfirmBtn) {
      els.contactDeleteConfirmBtn.addEventListener('click', handleConfirmDeleteContact);
    }
    if (els.contactDeleteCancelBtn) {
      els.contactDeleteCancelBtn.addEventListener('click', function () {
        closeModal(els.contactDeleteModal);
      });
    }
    if (els.contactDeleteCloseBtn) {
      els.contactDeleteCloseBtn.addEventListener('click', function () {
        closeModal(els.contactDeleteModal);
      });
    }

    if (els.phrasesList) {
      els.phrasesList.addEventListener('click', function (event) {
        var btn = event.target.closest('.stitch-phrase-option');
        if (!btn) return;
        var phrase = btn.getAttribute('data-phrase');
        if (!phrase) return;

        els.phrasesList.querySelectorAll('.stitch-phrase-option').forEach(function (opt) {
          var active = opt === btn;
          opt.classList.toggle('is-selected', active);
          opt.setAttribute('aria-checked', String(active));
        });

        state.selectedPhrase = phrase;
        syncFlashcardDisplay();
      });
    }

    if (els.showResponderBtn) {
      els.showResponderBtn.addEventListener('click', openPresentationMode);
    }
    if (els.flashcardSpeakBtn) {
      els.flashcardSpeakBtn.addEventListener('click', speakFlashcard);
    }
    if (els.flashcardCopyBtn) {
      els.flashcardCopyBtn.addEventListener('click', copyFlashcard);
    }

    if (els.exitPresentationBtn) {
      els.exitPresentationBtn.addEventListener('click', closePresentationMode);
    }
    if (els.presentationSpeakBtn) {
      els.presentationSpeakBtn.addEventListener('click', speakFlashcard);
    }
    if (els.presentationCopyBtn) {
      els.presentationCopyBtn.addEventListener('click', copyFlashcard);
    }

    document.addEventListener('keydown', function (event) {
      if (event.key !== 'Escape') return;
      if (els.presentationOverlay && !els.presentationOverlay.hidden) {
        closePresentationMode();
        return;
      }
      if (els.contactDeleteModal && !els.contactDeleteModal.hidden) {
        closeModal(els.contactDeleteModal);
        return;
      }
      if (els.contactFormModal && !els.contactFormModal.hidden) {
        closeModal(els.contactFormModal);
        return;
      }
      if (els.sosConfirmModal && !els.sosConfirmModal.hidden) {
        closeModal(els.sosConfirmModal);
      }
    });
  }

  async function loadAuthenticatedEmergencyState() {
    setAlert('', '');
    try {
      var results = await Promise.all([
        apiFetch('/api/user/profile'),
        apiFetch('/api/user/emergency-contacts')
      ]);

      var profileData = results[0];
      var contactsData = results[1];

      state.user = profileData.user || null;
      state.contacts = Array.isArray(contactsData.contacts) ? contactsData.contacts : [];
      renderContacts();
    } catch (err) {
      if (err && err.message === 'Authentication required.') return;
      setAlert('Unable to Load Contacts', err.message || 'Could not reach MySQL service.');
    }
  }

  document.addEventListener('DOMContentLoaded', function () {
    cacheElements();
    bindEvents();
    syncFlashcardDisplay();
    loadAuthenticatedEmergencyState();
  });
})();
