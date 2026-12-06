const header = document.querySelector('[data-header]');
const menuButton = document.querySelector('[data-menu-button]');
const mobileNav = document.querySelector('[data-mobile-nav]');
const syncHeader = () => header.classList.toggle('is-scrolled', window.scrollY > 16);
syncHeader();
window.addEventListener('scroll', syncHeader, { passive: true });
if (document.body.dataset.solidHeader === 'true') header.classList.add('solid');

function setMenu(open) {
  mobileNav.classList.toggle('is-open', open);
  document.body.classList.toggle('menu-open', open);
  menuButton.setAttribute('aria-expanded', String(open));
  menuButton.setAttribute('aria-label', open ? '메뉴 닫기' : '메뉴 열기');
}
menuButton.addEventListener('click', () => setMenu(!mobileNav.classList.contains('is-open')));
mobileNav.addEventListener('click', (event) => {
  if (event.target.closest('a')) setMenu(false);
});
document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape' && mobileNav.classList.contains('is-open')) {
    setMenu(false);
    menuButton.focus();
  }
});

const lightbox = document.createElement('dialog');
lightbox.className = 'photo-dialog';
lightbox.setAttribute('aria-label', '사진 크게 보기');
lightbox.innerHTML = '<form method="dialog"><button aria-label="사진 닫기">×</button></form><img alt="">';
document.body.append(lightbox);
const enlarged = lightbox.querySelector('img');
document.addEventListener('click', (event) => {
  const trigger = event.target.closest('[data-lightbox]');
  if (!trigger) return;
  enlarged.src = trigger.dataset.lightbox;
  enlarged.alt = trigger.querySelector('img').alt;
  lightbox.showModal();
});
lightbox.addEventListener('click', (event) => {
  if (event.target === lightbox) lightbox.close();
});
lightbox.addEventListener('close', () => enlarged.removeAttribute('src'));

const slideshow = document.querySelector('[data-intro-slideshow]');
if (slideshow) {
  const photos = [...slideshow.querySelectorAll('img')];
  const dots = [...slideshow.querySelectorAll('[data-slide]')];
  const toggle = slideshow.querySelector('[data-slideshow-toggle]');
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  let playing = !reducedMotion.matches;
  let visible = false;
  let current = 0;
  let timer;

  function showPhoto(index) {
    photos[current].hidden = true;
    dots[current].setAttribute('aria-current', 'false');
    current = index;
    photos[current].hidden = false;
    dots[current].setAttribute('aria-current', 'true');
  }

  function syncPlayback() {
    window.clearInterval(timer);
    toggle.textContent = playing ? '일시정지' : '자동 재생';
    if (playing && visible && !document.hidden) {
      timer = window.setInterval(() => showPhoto((current + 1) % photos.length), 5500);
    }
  }

  for (const dot of dots) {
    dot.addEventListener('click', () => {
      playing = false;
      showPhoto(Number(dot.dataset.slide));
      syncPlayback();
    });
  }

  toggle.addEventListener('click', () => {
    playing = !playing;
    syncPlayback();
  });
  reducedMotion.addEventListener('change', ({ matches }) => {
    if (matches) playing = false;
    syncPlayback();
  });
  document.addEventListener('visibilitychange', syncPlayback);
  const observer = new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting;
    if (visible) {
      for (const photo of photos) photo.loading = 'eager';
    }
    syncPlayback();
  }, { threshold: 0.3 });
  observer.observe(slideshow);
  syncPlayback();
  slideshow.querySelector('[data-slideshow-controls]').hidden = false;
}
