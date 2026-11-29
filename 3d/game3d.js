'use strict';
// Extra controls of the 3D version: camera mode, tilting and a short help.
(() => {
  const msg3d = 'In 3D: drag with the middle mouse button (or Alt + drag) to turn and tilt the view. Press V for perspective, Page Up / Page Down to tilt.';
  document.addEventListener('DOMContentLoaded', () => {
    const btn = document.getElementById('btn-cam');
    const toggle = () => {
      const on = Game.renderer.togglePerspective();
      btn.classList.toggle('active', on);
      Game.news(on ? 'Perspective view: like a camera. Zoom in to see the streets from close up.' : 'Classic view: like the 2D version, but in 3D.', -1, 'info');
    };
    btn.addEventListener('click', toggle);
    window.addEventListener('keydown', e => {
      if (!Game.running || Game.modalOpen) return;
      if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT')) return;
      if (e.key === 'v' || e.key === 'V') toggle();
      else if (e.key === 'PageUp') { Game.renderer.tilt(0.08); e.preventDefault(); }
      else if (e.key === 'PageDown') { Game.renderer.tilt(-0.08); e.preventDefault(); }
    });
    // show the camera hint when a city starts and add it to the help window
    const start = Game.start.bind(Game);
    Game.start = (...a) => { start(...a); setTimeout(() => Game.news(msg3d, -1, 'info'), 2500); };
    const help = Game.showHelp.bind(Game);
    Game.showHelp = () => {
      help();
      const body = document.getElementById('modal-body');
      body.insertAdjacentHTML('afterbegin', `<h3>3D view</h3><table class="keys">
        <tr><td>Middle mouse / Alt + drag</td><td>Turn and tilt the view freely</td></tr>
        <tr><td>Z / X</td><td>Turn the view by 90 degrees</td></tr>
        <tr><td>V or 🎥</td><td>Switch between the classic view and perspective</td></tr>
        <tr><td>Page Up / Page Down</td><td>Tilt the view</td></tr></table>`);
    };
  });
})();
