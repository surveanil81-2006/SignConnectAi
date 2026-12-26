/**
 * main.js
 * Shared frontend initialization, navigation interactions, scroll reveals,
 * and visual accessibility notifications for SignConnect AI.
 */

(function () {
  'use strict';

  function initHeaderScroll() {
    var header = document.getElementById('site-header');
    if (!header) return;

    function updateHeader() {
      if (window.scrollY > 12) {
        header.classList.add('is-scrolled');
      } else {
        header.classList.remove('is-scrolled');
      }
    }

    updateHeader();
    window.addEventListener('scroll', updateHeader, { passive: true });
  }

  function initMobileNav() {
    var toggleBtn = document.getElementById('nav-toggle');
    var drawer = document.getElementById('mobile-drawer');
    if (!toggleBtn || !drawer) return;

    function setMenuOpen(isOpen) {
      drawer.classList.toggle('is-open', isOpen);
      toggleBtn.setAttribute('aria-expanded', String(isOpen));
      toggleBtn.setAttribute('aria-label', isOpen ? 'Close navigation menu' : 'Open navigation menu');
      drawer.setAttribute('aria-hidden', String(!isOpen));
      document.body.style.overflow = isOpen ? 'hidden' : '';
    }

    toggleBtn.addEventListener('click', function () {
      var isOpen = drawer.classList.contains('is-open');
      setMenuOpen(!isOpen);
    });

    drawer.querySelectorAll('a').forEach(function (link) {
      link.addEventListener('click', function () {
        setMenuOpen(false);
      });
    });

    document.addEventListener('keydown', function (event) {
      if (event.key === 'Escape' && drawer.classList.contains('is-open')) {
        setMenuOpen(false);
        toggleBtn.focus();
      }
    });

    window.addEventListener('resize', function () {
      if (window.innerWidth > 768 && drawer.classList.contains('is-open')) {
        setMenuOpen(false);
      }
    });
  }

  function initActiveNavOnScroll() {
    var navLinks = document.querySelectorAll('.nav-links a[href^="#"]');
    if (!navLinks.length) return;

    var sections = [];
    navLinks.forEach(function (link) {
      var targetId = link.getAttribute('href').slice(1);
      var section = document.getElementById(targetId);
      if (section) {
        sections.push({ link: link, section: section });
      }
    });

    if (!sections.length) return;

    function onScroll() {
      var scrollPos = window.scrollY + 120;
      var activeLink = sections[0].link;

      sections.forEach(function (item) {
        if (scrollPos >= item.section.offsetTop) {
          activeLink = item.link;
        }
      });

      navLinks.forEach(function (link) {
        link.classList.toggle('is-active', link === activeLink);
      });
    }

    window.addEventListener('scroll', onScroll, { passive: true });
    onScroll();
  }

  function initScrollReveal() {
    var revealItems = document.querySelectorAll('.reveal');
    if (!revealItems.length) return;

    if (!('IntersectionObserver' in window)) {
      revealItems.forEach(function (el) {
        el.classList.add('is-visible');
      });
      return;
    }

    var observer = new IntersectionObserver(
      function (entries, obs) {
        entries.forEach(function (entry) {
          if (entry.isIntersecting) {
            entry.target.classList.add('is-visible');
            obs.unobserve(entry.target);
          }
        });
      },
      { threshold: 0.12, rootMargin: '0px 0px -30px 0px' }
    );

    revealItems.forEach(function (el) {
      observer.observe(el);
    });
  }

  function showVisualNotice(message) {
    var toast = document.getElementById('visual-toast');
    var toastMsg = document.getElementById('visual-toast-message');
    if (!toast || !toastMsg || !message) return;

    toastMsg.textContent = message;
    toast.classList.add('is-visible');

    window.clearTimeout(showVisualNotice._timer);
    showVisualNotice._timer = window.setTimeout(function () {
      toast.classList.remove('is-visible');
    }, 3200);
  }

  function initSavedAccessibilityPrefs() {
    try {
      var savedSize = localStorage.getItem('signconnect_text_size');
      document.documentElement.classList.remove('a11y-text-small', 'a11y-large-text');
      if (savedSize === 'Small') {
        document.documentElement.classList.add('a11y-text-small');
      } else if (savedSize === 'Large' || (!savedSize && localStorage.getItem('signconnect_large_text') === 'true')) {
        document.documentElement.classList.add('a11y-large-text');
      }
      if (localStorage.getItem('signconnect_high_contrast') === 'true') {
        document.documentElement.classList.add('a11y-high-contrast');
      }
    } catch (err) {
      // Storage may be unavailable in restricted contexts; fail silently.
    }
  }

  window.SignConnectUI = {
    showNotice: showVisualNotice
  };

  document.addEventListener('DOMContentLoaded', function () {
    initSavedAccessibilityPrefs();
    initHeaderScroll();
    initMobileNav();
    initActiveNavOnScroll();
    initScrollReveal();
  });
})();
