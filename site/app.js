(function () {
  'use strict';

  document.documentElement.classList.add('js');

  var status = document.getElementById('copy-status');

  function announce(message) {
    if (status) status.textContent = message;
  }

  function fallbackCopy(text) {
    var area = document.createElement('textarea');
    area.value = text;
    area.setAttribute('readonly', '');
    area.style.position = 'fixed';
    area.style.top = '-1000px';
    area.style.opacity = '0';
    document.body.appendChild(area);
    area.select();
    var ok = false;
    try {
      ok = document.execCommand('copy');
    } catch (error) {
      ok = false;
    }
    document.body.removeChild(area);
    return ok;
  }

  function copyText(text) {
    if (navigator.clipboard && window.isSecureContext) {
      return navigator.clipboard.writeText(text).then(
        function () {
          return true;
        },
        function () {
          return fallbackCopy(text);
        }
      );
    }
    return Promise.resolve(fallbackCopy(text));
  }

  Array.prototype.forEach.call(document.querySelectorAll('.copy-btn'), function (button) {
    var label = button.querySelector('.copy-label') || button;
    var initial = label.textContent;
    var timer = null;

    button.addEventListener('click', function () {
      var text = button.getAttribute('data-copy');
      if (!text) {
        var block = button.closest('.code-block') || button.closest('.command-card');
        var code = block ? block.querySelector('code') : null;
        text = code ? code.textContent.trim() : '';
      }
      if (!text) return;

      copyText(text).then(function (ok) {
        if (timer) window.clearTimeout(timer);
        if (ok) {
          label.textContent = 'Copied';
          button.classList.add('copied');
          announce(initial + ' copied to clipboard.');
        } else {
          label.textContent = 'Copy failed';
          announce('Could not copy. Select the command and copy it manually.');
        }
        timer = window.setTimeout(function () {
          label.textContent = initial;
          button.classList.remove('copied');
        }, 1700);
      });
    });
  });

  Array.prototype.forEach.call(document.querySelectorAll('[data-nav-toggle]'), function (toggle) {
    var id = toggle.getAttribute('aria-controls');
    var nav = id ? document.getElementById(id) : null;
    if (!nav) return;

    function setOpen(open) {
      nav.classList.toggle('open', open);
      toggle.setAttribute('aria-expanded', open ? 'true' : 'false');
    }

    toggle.addEventListener('click', function () {
      setOpen(!nav.classList.contains('open'));
    });

    Array.prototype.forEach.call(nav.querySelectorAll('a'), function (link) {
      link.addEventListener('click', function () {
        setOpen(false);
      });
    });

    document.addEventListener('keydown', function (event) {
      if (event.key === 'Escape' && nav.classList.contains('open')) {
        setOpen(false);
        toggle.focus();
      }
    });
  });
})();
