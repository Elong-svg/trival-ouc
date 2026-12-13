import tourGuide from './tour-guide.js';
import { stopSpeech } from './speech.js';

function viewFromUrl() {
  return new URLSearchParams(location.search).get('view') === 'tour' ? 'tour' : 'assistant';
}

function init(closeDrawer) {
  const assistant = document.getElementById('assistant-app');
  const tour = document.getElementById('tour-view');
  const tourLink = document.getElementById('tour-link');
  const tourBack = document.getElementById('tour-back-btn');
  let returnTarget = tourLink;

  function show(view) {
    const showTour = view === 'tour';
    if (showTour === (tour.style.display === 'flex')) return;
    stopSpeech();
    closeDrawer();
    assistant.style.display = showTour ? 'none' : '';
    tour.style.display = showTour ? 'flex' : 'none';
    if (showTour) {
      tourGuide.init();
      tourBack.focus({ preventScroll: true });
    } else {
      tourGuide.destroy();
      const menu = document.getElementById('hamburger-btn');
      const target = menu.offsetWidth && returnTarget === tourLink ? menu : returnTarget;
      target.focus({ preventScroll: true });
    }
  }

  for (const link of document.querySelectorAll('[data-tour-link]')) {
    link.addEventListener('click', event => {
      if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
      event.preventDefault();
      returnTarget = link;
      const url = new URL(location.href);
      url.searchParams.set('view', 'tour');
      history.pushState({ ...history.state, tourFromAssistant: true }, '', url);
      show('tour');
    });
  }

  window.addEventListener('popstate', () => show(viewFromUrl()));
  tourBack.addEventListener('click', () => {
    const url = new URL(location.href);
    const course = Number(url.searchParams.get('course'));
    if (course > 0) {
      location.assign('/classroom/courses/' + course);
    } else if (history.state?.tourFromAssistant) {
      history.back();
    } else if (url.searchParams.get('from') === 'map') {
      const map = new URL('map.html', url);
      const referrer = new URL(document.referrer || url);
      if (history.length > 1 && referrer.origin === map.origin && referrer.pathname === map.pathname) {
        history.back();
      } else {
        location.replace(map.href);
      }
    } else {
      url.searchParams.delete('view');
      history.replaceState(history.state, '', url);
      show('assistant');
    }
  });

  document.getElementById('tour-menu-btn').onclick = () => {
    if (tourGuide.classCourse) tourGuide._showArriveConfirm();
    else if (tourGuide.currentRoute) tourGuide.showRouteDrawer();
    else tourGuide.showGradeModal();
  };
  show(viewFromUrl());
}

export default { init };
