// Toon 3D embed bridge: appended to public/toon3d/engine.html by scripts/sync-toon3d-engine.mjs.
// Active when the page is opened with ?embed=1 (front preview inside an iframe) or when the server
// inlines window.__TOON3D_SCENE__ (render). Shows only the composited frame (3D + caption + vignette)
// and exposes window.__dtSeek(t) for the html_svg renderer.
(function () {
  var qs = new URLSearchParams(location.search);
  if (qs.get('embed') !== '1' && !window.__TOON3D_SCENE__) return;

  var st = document.createElement('style');
  st.textContent =
    'html,body{background:#000!important}body *{visibility:hidden!important}' +
    '#dt-frame{visibility:visible!important;position:fixed!important;inset:0!important;width:100vw!important;' +
    'height:100vh!important;object-fit:contain;z-index:2147483647!important}';
  document.head.appendChild(st);

  var preview = !window.__TOON3D_SCENE__;
  var W = preview ? 540 : 720;
  var H = preview ? 960 : 1280;
  var scene = null, ready = false, pending = null;
  var playing = false, t = 0, lastTs = 0, lastDraw = 0;

  function engineOk() {
    // renderer/camera are created by the engine's init after parse; wait for them, not just the functions
    return window.THREE && typeof window.prepareDeterministicRender === 'function' && typeof loadScene === 'function' &&
      typeof renderer !== 'undefined' && !!renderer && typeof camera !== 'undefined' && !!camera;
  }
  function post(type, data) {
    if (preview && window.parent !== window) window.parent.postMessage(Object.assign({ type: 'toon3d:' + type }, data || {}), '*');
  }
  function takeAt(time) {
    var tk = (scene && scene.takes) || [], i = 0;
    for (var k = 0; k < tk.length; k++) if (time >= (tk[k].start || 0)) i = k;
    return tk[i] ? tk[i].id : null;
  }
  function boot() {
    if (ready || !pending) return;
    if (!engineOk()) return void setTimeout(boot, 50);
    scene = pending;
    scene.slug = scene.slug || 'toon3d_user';
    scene.world = 'western';
    activeScenesMap[scene.slug] = scene;
    window.prepareDeterministicRender(W, H, scene.slug);
    ready = true;
    draw(t);
    post('ready', { duration: scene.duration });
  }
  function draw(time) {
    if (!ready) return;
    t = Math.max(0, Math.min(time, (scene.duration || 1) - 0.001));
    window.setDeterministicStageTime(t);
    window.compositeCaptionFrame(document.getElementById('three-canvas'));
    var c = window.__capCanvas;
    if (c && !c.id) { c.id = 'dt-frame'; document.body.appendChild(c); }
  }
  function load(sc) {
    ready = false; playing = false; t = 0;
    pending = JSON.parse(JSON.stringify(sc));
    boot();
  }

  window.__dtSeek = function (time) {
    if (!ready) boot();
    if (!ready) return;
    draw(time);
  };

  if (window.__TOON3D_SCENE__) { load(window.__TOON3D_SCENE__); return; }

  // Preview: the parent page drives playback through postMessage
  function loop(ts) {
    requestAnimationFrame(loop);
    if (!playing || !ready) { lastTs = ts; return; }
    t += (ts - lastTs) / 1000; lastTs = ts;
    if (t >= scene.duration) { t = scene.duration - 0.001; playing = false; post('ended'); }
    if (ts - lastDraw < 45 && playing) return; // ~22 fps keeps the preview light
    lastDraw = ts;
    draw(t);
    post('time', { t: t, take: takeAt(t) });
  }
  requestAnimationFrame(loop);

  window.addEventListener('message', function (ev) {
    var m = ev.data || {};
    if (m.type === 'toon3d:load' && m.scene) load(m.scene);
    else if (m.type === 'toon3d:play') { if (ready && t >= scene.duration - 0.01) t = 0; playing = true; }
    else if (m.type === 'toon3d:pause') playing = false;
    else if (m.type === 'toon3d:seek') { draw(Number(m.t) || 0); post('time', { t: t, take: takeAt(t) }); }
  });
  post('loaded');
})();
