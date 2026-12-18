/* signature.js — 손가락/마우스 서명 캔버스 */
(function () {
  function createPad(canvas, onChange) {
    var ctx = canvas.getContext('2d');
    var strokes = [];
    var cur = null;

    function resize() {
      var r = canvas.getBoundingClientRect();
      var dpr = window.devicePixelRatio || 1;
      canvas.width = Math.round(r.width * dpr);
      canvas.height = Math.round(r.height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      redraw();
    }
    function style() {
      ctx.lineWidth = 2.6; ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.strokeStyle = '#111';
    }
    function redraw() {
      var r = canvas.getBoundingClientRect();
      ctx.clearRect(0, 0, r.width, r.height);
      style();
      strokes.forEach(function (s) {
        ctx.beginPath();
        s.forEach(function (p, i) { if (i) ctx.lineTo(p.x, p.y); else ctx.moveTo(p.x, p.y); });
        if (s.length === 1) ctx.lineTo(s[0].x + 0.1, s[0].y);
        ctx.stroke();
      });
    }
    function pos(e) {
      var r = canvas.getBoundingClientRect();
      return { x: e.clientX - r.left, y: e.clientY - r.top };
    }
    canvas.addEventListener('pointerdown', function (e) {
      e.preventDefault();
      canvas.setPointerCapture(e.pointerId);
      cur = [pos(e)];
      strokes.push(cur);
      redraw();
    });
    canvas.addEventListener('pointermove', function (e) {
      if (!cur) return;
      e.preventDefault();
      cur.push(pos(e));
      redraw();
    });
    function end() { if (cur) { cur = null; if (onChange) onChange(); } }
    canvas.addEventListener('pointerup', end);
    canvas.addEventListener('pointercancel', end);
    window.addEventListener('resize', resize);
    resize();

    return {
      clear: function () { strokes = []; redraw(); if (onChange) onChange(); },
      strokes: function () { return strokes; },
      resize: resize,
      // 흰 배경 PNG (PDF에 깔끔하게 들어가도록 여백을 잘라냄)
      toDataURL: function () {
        var pts = [].concat.apply([], strokes);
        var minX = Math.min.apply(null, pts.map(function (p) { return p.x; })) - 6;
        var minY = Math.min.apply(null, pts.map(function (p) { return p.y; })) - 6;
        var maxX = Math.max.apply(null, pts.map(function (p) { return p.x; })) + 6;
        var maxY = Math.max.apply(null, pts.map(function (p) { return p.y; })) + 6;
        var scale = 2;
        var out = document.createElement('canvas');
        out.width = Math.max(1, Math.round((maxX - minX) * scale));
        out.height = Math.max(1, Math.round((maxY - minY) * scale));
        var o = out.getContext('2d');
        o.fillStyle = '#fff'; o.fillRect(0, 0, out.width, out.height);
        o.setTransform(scale, 0, 0, scale, -minX * scale, -minY * scale);
        o.lineWidth = 2.6; o.lineCap = 'round'; o.lineJoin = 'round'; o.strokeStyle = '#111';
        strokes.forEach(function (s) {
          o.beginPath();
          s.forEach(function (p, i) { if (i) o.lineTo(p.x, p.y); else o.moveTo(p.x, p.y); });
          if (s.length === 1) o.lineTo(s[0].x + 0.1, s[0].y);
          o.stroke();
        });
        return out.toDataURL('image/png');
      },
    };
  }
  window.SignaturePad = { createPad: createPad };
})();
