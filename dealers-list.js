(function () {
  var LONG_COUNTRY = 12;

  function groupDealers() {
    var lists = new Set();
    document.querySelectorAll('[data-continent-group] [data-country]').forEach(function (item) {
      if (item.parentElement) lists.add(item.parentElement);
    });

    lists.forEach(function (list) {
      if (list.hasAttribute('data-grouped')) return;
      var items = Array.prototype.slice.call(list.querySelectorAll(':scope > [data-country]'));
      var groups = {};
      items.forEach(function (item) {
        var country = (item.getAttribute('data-country') || '').trim() || 'Other';
        (groups[country] = groups[country] || []).push(item);
      });

      var countries = Object.keys(groups).sort(function (a, b) {
        return a.localeCompare(b, 'en');
      });

      list.removeAttribute('role');
      countries.forEach(function (country) {
        var group = document.createElement('div');
        group.className = 'dealers-country-k';
        group.setAttribute('data-country-group', country);
        if (groups[country].length > LONG_COUNTRY) group.setAttribute('data-country-long', '');

        var heading = document.createElement('h3');
        heading.className = 'dealers-country-name-k text-style-allcaps text-size-small';
        heading.textContent = country;

        var inner = document.createElement('div');
        inner.className = 'dealers-country-list-k';
        inner.setAttribute('role', 'list');
        groups[country].forEach(function (item) { inner.appendChild(item); });

        group.appendChild(heading);
        group.appendChild(inner);
        list.appendChild(group);
      });
      list.setAttribute('data-grouped', '');
    });
  }

  function keepClickedCardInPlace() {
    document.querySelectorAll('details[data-continent-group]').forEach(function (card) {
      var summary = card.querySelector('summary');
      var before = null;
      summary.addEventListener('click', function () {
        before = card.open ? null : summary.getBoundingClientRect().top;
      });
      card.addEventListener('toggle', function () {
        if (!card.open || before === null) return;
        var shift = summary.getBoundingClientRect().top - before;
        before = null;
        if (shift) window.scrollBy(0, shift);
      });
    });
  }

  function init() {
    groupDealers();
    keepClickedCardInPlace();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
