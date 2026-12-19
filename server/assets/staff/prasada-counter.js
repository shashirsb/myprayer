// Prasada counter screens: the number pad types into the coupon box, the quantity buttons set how many to serve. The server decides everything.
(function () {
  var number = document.querySelector('[data-pc-number]');
  var keys = document.querySelector('[data-pc-keys]');
  if (number && keys) {
    keys.addEventListener('click', function (ev) {
      var b = ev.target.closest('button[data-key]'); if (!b) return;
      var k = b.getAttribute('data-key');
      number.value = k === 'back' ? number.value.slice(0, -1) : number.value + k;
      number.focus();
    });
    number.focus();
    number.setSelectionRange(number.value.length, number.value.length);
  }
  var qty = document.querySelector('[data-pc-quantity]');
  var box = document.querySelector('[data-pc-qty]');
  var go = document.querySelector('[data-pc-serve]');
  if (qty && box) {
    box.addEventListener('click', function (ev) {
      var b = ev.target.closest('button[data-qty]'); if (!b) return;
      qty.value = b.getAttribute('data-qty');
      box.querySelectorAll('button[data-qty]').forEach(function (x) { x.setAttribute('aria-pressed', x === b ? 'true' : 'false'); });
      var n = Number(qty.value), unit = qty.getAttribute('data-unit') || 'unit';
      if (go) go.textContent = 'Serve ' + n + ' ' + unit + (n === 1 ? '' : 's');
    });
  }
})();
