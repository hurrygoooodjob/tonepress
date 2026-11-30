(() => {
  'use strict';

  const motion = matchMedia('(prefers-reduced-motion: reduce)');
  const springs = new WeakMap();
  // Closed-form response of a damped spring, sampled into Web Animations keyframes.
  const damping = .76, frequency = 22, seconds = .36;
  const root = Math.sqrt(1 - damping * damping), oscillation = frequency * root;
  const sampleCount = 24;
  const response = Array.from({length: sampleCount + 1}, (_, i) => {
    if (i === sampleCount) return 1;
    const time = seconds * i / sampleCount;
    return 1 - Math.exp(-damping * frequency * time) *
      (Math.cos(oscillation * time) + damping / root * Math.sin(oscillation * time));
  });
  const styles = (left, top, width, height) => ({left: `${left}px`, top: `${top}px`, width: `${width}px`, height: `${height}px`});
  const interpolate = (from, to, scale) => from + (to - from) * scale;

  function mountRail(rail, selector) {
    if (!rail || springs.has(rail)) return;
    const marker = document.createElement('span');
    marker.className = 'rail-marker';
    marker.setAttribute('aria-hidden', 'true');
    const state = {marker, selector, animation: null};
    springs.set(rail, state);
    rail.prepend(marker);
    if ('ResizeObserver' in window) {
      state.observer = new ResizeObserver(() => updateRail(rail, false));
      state.observer.observe(rail);
    } else addEventListener('resize', () => updateRail(rail, false));
    motion.addEventListener?.('change', () => updateRail(rail, false));
    updateRail(rail, false);
  }

  function relative(container, box, rail) {
    return [box.left - container.left - rail.clientLeft, box.top - container.top - rail.clientTop, box.width, box.height];
  }

  function updateRail(rail, move = true) {
    const state = springs.get(rail);
    if (!state) return;
    const {marker, selector} = state;
    const target = rail.querySelector(selector);
    const bounds = rail.getBoundingClientRect();
    const selected = target?.getBoundingClientRect();
    if (!bounds.width || !selected?.width || !selected.height) {
      state.animation?.cancel();
      state.animation = null;
      marker.hidden = true;
      delete rail.dataset.railReady;
      return;
    }
    const wasVisible = rail.hasAttribute('data-rail-ready');
    const origin = wasVisible ? relative(bounds, marker.getBoundingClientRect(), rail) : null;
    const finish = relative(bounds, selected, rail);
    state.animation?.cancel();
    state.animation = null;
    marker.hidden = false;
    Object.assign(marker.style, styles(...finish));
    rail.dataset.railReady = '';
    if (!origin || !move || motion.matches || typeof marker.animate !== 'function' ||
        !finish.some((value, index) => Math.abs(value - origin[index]) > .5)) return;
    const points = response.map((value, index) => ({
      ...styles(...finish.map((to, axis) => interpolate(origin[axis], to, value))),
      offset: index / sampleCount
    }));
    state.animation = marker.animate(points, {duration: seconds * 1000, easing: 'linear'});
  }

  window.TonepressSurfaces = {mountRail, updateRail};
})();
