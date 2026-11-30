(() => {
  'use strict';

  function viewFromURL() {
    if (location.hash === '#cover') return 'cover';
    if (location.hash === '#studio') return 'studio';
    const query = new URLSearchParams(location.search);
    return ['studio', 'library', 'effect', 'look', 'mosh'].some(key => query.has(key)) ? 'studio' : 'cover';
  }

  const root = document.documentElement;
  root.dataset.view = viewFromURL();

  function connect({enter, leave, pickFile}) {
    const cover = document.getElementById('cover');
    const studio = document.querySelector('.shell');
    const power = document.getElementById('enterStudio');
    const home = document.getElementById('returnToCover');
    const theme = document.querySelector('meta[name="theme-color"]');
    const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)');
    let active;
    let arrival;

    function show(view, file, focus) {
      if (active === view) {
        if (file) enter(file);
        return;
      }
      const revealed = Boolean(active);
      if (active === 'studio') leave();
      arrival?.cancel();
      active = view;
      const editing = view === 'studio';
      root.dataset.view = view;
      cover.hidden = editing;
      studio.hidden = !editing;
      if (theme) theme.content = editing ? '#0b0d09' : '#101814';
      if (editing) enter(file);
      if (focus) (editing ? home : power).focus({preventScroll:true});
      if (revealed && !reduceMotion.matches) {
        const surface = editing ? studio : cover;
        arrival = surface.animate?.([{opacity:.72}, {opacity:1}], {
          duration: 190, easing: 'cubic-bezier(.22,.72,.26,1)'
        });
      }
    }

    function navigate(view, file = null) {
      if (view !== active) {
        // A fragment keeps the document, local files and video decoder alive, including on file://.
        history.pushState(null, '', '#' + view);
      }
      show(view, file, true);
    }

    power.addEventListener('click', () => navigate('studio'));
    document.addEventListener('tonepress:open-studio', () => {
      if (active === 'cover') navigate('studio');
    });
    home.addEventListener('click', () => navigate('cover'));
    document.getElementById('coverImport').addEventListener('click', pickFile);
    document.addEventListener('keydown', event => {
      if (active === 'cover' && event.key === 'Enter' && !event.repeat &&
          (event.target === document.body || event.target === root)) {
        event.preventDefault();
        navigate('studio');
      }
    });
    const restore = () => show(viewFromURL(), null, true);
    window.addEventListener('popstate', restore);
    window.addEventListener('hashchange', restore);
    reduceMotion.addEventListener('change', () => { if (reduceMotion.matches) arrival?.cancel(); });
    show(viewFromURL(), null, false);
    return {openFile: file => navigate('studio', file)};
  }

  window.TonepressScreens = {connect};
})();
