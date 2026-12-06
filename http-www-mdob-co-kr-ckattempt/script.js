const data = window.SITE_DATA;
const base = document.body.dataset.base || "";

const resolvePath = (path) => `${base}${path}`;
const resolvePage = (path) => `${base}${path}`;

const header = document.querySelector("[data-header]");
const menuButton = document.querySelector("[data-menu-button]");
const mobileNav = document.querySelector("[data-mobile-nav]");

const syncHeader = () => {
  const solid = document.body.dataset.solidHeader === "true";
  header.classList.toggle("solid", solid);
  header.classList.toggle("is-scrolled", window.scrollY > 16);
};

syncHeader();
window.addEventListener("scroll", syncHeader, { passive: true });

if (menuButton && mobileNav) {
  menuButton.addEventListener("click", () => {
    const isOpen = mobileNav.classList.toggle("is-open");
    document.body.classList.toggle("menu-open", isOpen);
    menuButton.setAttribute("aria-expanded", String(isOpen));
  });

  mobileNav.addEventListener("click", (event) => {
    if (event.target.matches("a")) {
      mobileNav.classList.remove("is-open");
      document.body.classList.remove("menu-open");
      menuButton.setAttribute("aria-expanded", "false");
    }
  });
}

const roomUrl = (room) => resolvePage(`rooms/${room.slug}.html`);

const roomCard = (room) => `
  <article class="room-card">
    <a href="${roomUrl(room)}"><img src="${resolvePath(room.cover)}" alt="${room.name} 객실 사진"></a>
    <div class="room-card-body">
      <div class="room-meta">
        <span class="pill">${room.building}</span>
        <span class="pill">${room.view}</span>
      </div>
      <h3>${room.name}</h3>
      <p>${room.summary}</p>
      <a class="text-link" href="${roomUrl(room)}">상세 보기</a>
    </div>
  </article>
`;

document.querySelectorAll("[data-room-cards]").forEach((container) => {
  const limit = Number(container.dataset.limit || data.rooms.length);
  container.innerHTML = data.rooms.slice(0, limit).map(roomCard).join("");
});

document.querySelectorAll("[data-room-list]").forEach((container) => {
  container.innerHTML = data.rooms.map(roomCard).join("");
});

document.querySelectorAll("[data-facility-preview]").forEach((container) => {
  const limit = Number(container.dataset.limit || data.facilities.length);
  container.innerHTML = data.facilities
    .slice(0, limit)
    .map(
      (facility) => `
        <article class="facility-card">
          <img src="${resolvePath(facility.image)}" alt="${facility.name} 사진">
          <div class="facility-card-body">
            <h3>${facility.name}</h3>
          </div>
        </article>
      `,
    )
    .join("");
});

const galleryMarkup = (items) =>
  items
    .map(
      (item) => `
        <button class="gallery-item" type="button" data-lightbox="${resolvePath(item.image)}" aria-label="${item.title} 크게 보기">
          <img src="${resolvePath(item.image)}" alt="${item.title}">
          <span>${item.title}</span>
        </button>
      `,
    )
    .join("");

document.querySelectorAll("[data-gallery-preview]").forEach((container) => {
  const limit = Number(container.dataset.limit || 8);
  container.innerHTML = galleryMarkup(data.gallery.slice(0, limit));
});

document.querySelectorAll("[data-gallery-grid]").forEach((container) => {
  container.innerHTML = galleryMarkup(data.gallery);
});

document.querySelectorAll("[data-facility-grid]").forEach((container) => {
  container.innerHTML = data.facilities
    .map(
      (facility) => `
        <article class="facility-card">
          <img src="${resolvePath(facility.image)}" alt="${facility.name} 사진">
          <div class="facility-card-body"><h3>${facility.name}</h3></div>
        </article>
      `,
    )
    .join("");
});

const detail = document.querySelector("[data-room-detail]");

if (detail) {
  const slug = detail.dataset.roomDetail;
  const room = data.rooms.find((item) => item.slug === slug);

  if (room) {
    document.title = `${room.name} | 해변의 꿈`;
    detail.innerHTML = `
      <div class="room-detail-head">
        <div>
          <div class="section-label">Room Detail</div>
          <h2>${room.name}</h2>
          <p>${room.summary}</p>
          <div class="hero-actions">
            <a class="button primary" href="${data.reservationUrl}" target="_blank" rel="noreferrer">실시간 예약</a>
            <a class="button outline" href="tel:${data.phone}">전화문의</a>
          </div>
        </div>
        <aside class="detail-panel" aria-label="${room.name} 객실 정보">
          <div class="detail-row"><span>위치</span><strong>${room.building}</strong></div>
          <div class="detail-row"><span>구조</span><strong>${room.layout}</strong></div>
          <div class="detail-row"><span>전망</span><strong>${room.view}</strong></div>
        </aside>
      </div>
      <div class="photo-grid">
        ${room.images
          .map(
            (image, index) => `
              <button type="button" data-lightbox="${resolvePath(image)}" aria-label="${room.name} 사진 ${index + 1} 크게 보기">
                <img src="${resolvePath(image)}" alt="${room.name} 객실 사진 ${index + 1}">
              </button>
            `,
          )
          .join("")}
      </div>
    `;
  }
}

const lightbox = document.createElement("div");
lightbox.className = "lightbox";
lightbox.innerHTML = '<button type="button" aria-label="닫기">×</button><img alt="">';
document.body.append(lightbox);

const lightboxImage = lightbox.querySelector("img");
const closeLightbox = () => {
  lightbox.classList.remove("is-open");
  lightboxImage.removeAttribute("src");
};

document.addEventListener("click", (event) => {
  const trigger = event.target.closest("[data-lightbox]");
  if (!trigger) return;
  lightboxImage.src = trigger.dataset.lightbox;
  lightboxImage.alt = trigger.querySelector("img")?.alt || "확대 이미지";
  lightbox.classList.add("is-open");
});

lightbox.addEventListener("click", (event) => {
  if (event.target === lightbox || event.target.matches("button")) {
    closeLightbox();
  }
});

document.addEventListener("keydown", (event) => {
  if (event.key === "Escape") {
    closeLightbox();
  }
});
