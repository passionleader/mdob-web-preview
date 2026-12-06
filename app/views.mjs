import { readFileSync } from 'node:fs';
import { load } from 'cheerio';
import { groups, legacySite, original } from './storage.mjs';
import { challengeAction, challengeHost, reviewPasswordMax, reviewPasswordMin } from './review-protection.mjs';

const chars = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export const esc = (value = '') => String(value).replace(/[&<>"']/g, (char) => chars[char]);
const templates = Object.fromEntries(['index', 'facilities', 'gallery', 'guide', 'location', 'rooms/index']
  .map((name) => [name, readFileSync(new URL(name + '.html', original), 'utf8')]));
const fallback = '/assets/photos/site/main_33.jpg';
const reservation = legacySite.reservationUrl;
const houseIcon = `<svg width="24" height="24" viewBox="0 0 24 24" fill="none"
  stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" focusable="false">
  <path d="M3 11 12 4l9 7M17 7.8V5h2.5v4.7"/>
  <path d="M5.5 9.1V20h13V9.1M10 20v-5.5h4V20"/>
  <circle cx="12" cy="10" r="1.25"/>
</svg>`;
const seoulDate = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul', dateStyle: 'short' });
const date = (time) => seoulDate.format(new Date(time)).replaceAll('-', '.');
const urls = {
  room: '/rooms/index.html', facility: '/facilities.html', gallery: '/gallery.html',
  rate: '/guide.html', notice: '/notices', review: '/reviews', about: '/about', travel: '/travel',
};
export const photos = (post) => JSON.parse(post.photos);
export const postUrl = (post) => post.kind === 'room' ? '/rooms/' + post.id + '.html' : '/posts/' + post.id;
const photoUrl = (path) => '/' + path;
const cover = (post) => post && photos(post)[0] ? photoUrl(photos(post)[0]) : fallback;

export const csrfInput = (session) => `<input type="hidden" name="csrf" value="${esc(session.csrf)}">`;
export const button = (label, style = 'primary') => `<button class="button ${style}" type="submit">${esc(label)}</button>`;
const bookingButton = (href, label, style = 'primary') =>
  `<a class="button ${style}" href="${esc(href)}" target="_blank" rel="noopener noreferrer">${label}</a>`;
const hidden = (name, value) => `<input type="hidden" name="${name}" value="${esc(value)}">`;
const field = (label, name, value = '', attrs = '') =>
  `<label>${label}<input name="${name}" value="${esc(value)}" ${attrs}></label>`;
const area = (label, name, value = '', attrs = '') =>
  `<label>${label}<textarea name="${name}" rows="8" ${attrs}>${esc(value)}</textarea></label>`;

export function shell({ base = 'gallery', title, description, main, noindex = false, adjust, turnstile = false }) {
  const $ = load(templates[base]);
  for (const el of $('[href], [src]').toArray()) {
    for (const attr of ['href', 'src']) {
      const value = $(el).attr(attr);
      if (!value || /^(?:[a-z]+:|\/|#)/i.test(value)) continue;
      $(el).attr(attr, new URL(value, 'http://local/' + base + '.html').pathname);
    }
  }
  if (title) $('title').text(title + ' | 해변의 꿈');
  if (description || main) $('meta[name="description"]').attr('content', description || title + ' · 무의도 해변의 꿈 펜션');
  if (base === 'index' && process.env.NAVER_SITE_VERIFICATION?.trim()) {
    const tag = $('<meta name="naver-site-verification">')
      .attr('content', process.env.NAVER_SITE_VERIFICATION.trim());
    $('head').append(tag);
  }
  if (noindex) $('head').append('<meta name="robots" content="noindex">');
  $('head').append('<link rel="stylesheet" href="/site-extra.css">');
  $('script').remove();
  $('body').append('<script src="/site-ui.js" defer></script>');
  $('.brand-mark').attr('aria-hidden', 'true').html(houseIcon);
  $('.desktop-nav').append('<a href="/notices">공지</a><a href="/reviews">후기</a>');
  $('.mobile-nav > a').last().before('<a href="/notices">공지</a><a href="/reviews">후기</a>');
  $('.site-footer').append('<div class="site-footer-links"><a href="/about">펜션 소개</a><a href="/travel">무의도 관광</a><a href="/privacy">개인정보 안내</a><a href="/admin">관리자</a></div>');
  if (main !== undefined) $('main').html(main);
  if (main || !['index', 'gallery', 'facilities', 'guide', 'location', 'rooms/index'].includes(base)) {
    $('body').attr('data-solid-header', 'true');
  }
  if (turnstile) $('head').append(`<script src="${challengeHost}/turnstile/v0/api.js" async defer></script>`);
  adjust?.($);
  return $.html();
}

function simpleHeading(title, description = '') {
  return `<div class="section-head"><div><h1>${esc(title)}</h1>${description ? `<p>${esc(description)}</p>` : ''}</div></div>`;
}

export function simplePage(title, body, options = {}) {
  return shell({
    title, main: `<section class="section content-page">${simpleHeading(title, options.intro)}${body}</section>`,
    ...options,
  });
}

function image(path, label, zoom = false) {
  const url = esc(photoUrl(path));
  const img = `<img src="${url}" alt="${esc(label)}" loading="lazy" decoding="async">`;
  return zoom ? `<button type="button" data-lightbox="${url}" aria-label="${esc(label)} 크게 보기">${img}</button>` : img;
}

const empty = (kind) => `<p class="empty-state">등록된 ${groups[kind]} 글이 없습니다.</p>`;
function photoCard(post) {
  const photo = photos(post)[0];
  const decorated = post.kind === 'room' ? `<p class="card-detail">${esc(post.details.split('\n')[0])}</p>` : '';
  return `<article class="room-card">
    ${photo ? `<a href="${postUrl(post)}" tabindex="-1" aria-hidden="true">${image(photo, post.title)}</a>` : ''}
    <div class="room-card-body">${decorated}<h3><a href="${postUrl(post)}">${esc(post.title)}</a></h3>
    ${post.kind === 'room' && post.body ? `<p>${esc(post.body)}</p>` : ''}
    ${post.kind === 'gallery' ? `<p class="card-detail">${date(post.created_at)}</p>` : ''}</div></article>`;
}

function textCard(post) {
  const previewPhoto = post.kind === 'review' ? photos(post)[0] : undefined;
  return `<article class="guide-card post-card">
    <h3><a href="${postUrl(post)}">${esc(post.title)}</a></h3>
    ${post.kind === 'review' && post.author ? `<p class="card-detail">${esc(post.author)} · ${date(post.created_at)}</p>` : ''}
    ${post.kind === 'notice' ? `<p class="card-detail">${date(post.created_at)}</p>` : ''}
    ${post.body ? `<p class="post-preview">${esc(post.body.slice(0, 190))}${post.body.length > 190 ? '…' : ''}</p>` : ''}
    ${previewPhoto ? `<a class="review-photo-preview" href="${postUrl(post)}" tabindex="-1" aria-hidden="true">${image(previewPhoto, `${post.title} 첨부 사진`)}</a>` : ''}
  </article>`;
}

export function pager(url, page, more) {
  const separator = url.includes('?') ? '&amp;' : '?';
  if (page === 1 && !more) return '';
  return `<nav class="pager" aria-label="페이지 이동">
    ${page > 1 ? `<a class="button outline" href="${url}${separator}page=${page - 1}">이전</a>` : ''}
    <span>${page} 페이지</span>
    ${more ? `<a class="button outline" href="${url}${separator}page=${page + 1}">다음</a>` : ''}
  </nav>`;
}

export function publicPage({ base, list, rooms = [], facilities = [], gallery = [], notices = [], booking, navigation = '' }) {
  return shell({
    base, adjust($) {
      $('[data-room-cards]').html(rooms.map(photoCard).join('') || empty('room'));
      $('[data-room-list]').html(list?.map(photoCard).join('') || empty('room')).after(navigation);
      $('[data-facility-preview]').html(facilities.map(photoCard).join('') || empty('facility'));
      $('[data-facility-grid]').html(list?.map(photoCard).join('') || empty('facility')).after(navigation);
      $('[data-gallery-preview]').removeClass('masonry-grid').addClass('room-grid').html(gallery.map(photoCard).join('') || empty('gallery'));
      $('[data-gallery-grid]').removeClass('masonry-grid').addClass('room-grid').html(list?.map(photoCard).join('') || empty('gallery')).after(navigation);
      if (base === 'index' && notices.length) $('main .cta-section').before(
        `<section class="section"><div class="section-head"><h2>공지사항</h2><a class="text-link" href="/notices">전체 공지</a></div><div class="post-stack">${notices.map(textCard).join('')}</div></section>`);
      if (base === 'gallery') {
        $('.page-hero img').attr('src', cover(list[0]));
      }
      if (base === 'guide') {
        $('.guide-layout').replaceWith(`<section class="section"><div class="post-stack">${list.map(textCard).join('') || empty('rate')}</div>${navigation}</section>`);
      }
      if (booking && ['index', 'guide'].includes(base)) {
        $('main a').filter((_, el) => $(el).attr('href') === reservation).first()
          .after(' ' + bookingButton(booking, '네이버 예약', 'outline'));
      }
    },
  });
}

export function publicBoard(kind, list, navigation, { message } = {}) {
  const lead = kind === 'review'
    ? `<div class="post-actions"><a class="button primary" href="/reviews/new">후기 쓰기</a></div>${reviewMessage(message)}`
    : '';
  return simplePage(groups[kind], lead + `<div class="post-stack">${list.map(textCard).join('') || empty(kind)}</div>` + navigation);
}

const reviewMessage = (message, error = false) => message
  ? `<p class="form-note" role="${error ? 'alert' : 'status'}">${esc(message)}</p>` : '';

export function reviewEditor({ session, post, fields = post || {}, feedback, action = 'new', siteKey }) {
  const editing = action === 'edit';
  const deleting = action === 'delete';
  const title = deleting ? '후기 삭제' : editing ? '후기 수정' : '후기 쓰기';
  const target = post ? `/reviews/${post.id}/${action}` : '/reviews';
  const back = post ? postUrl(post) : '/reviews';
  const password = field('글 비밀번호', 'password', '',
    `type="password" required minlength="${reviewPasswordMin}" maxlength="${reviewPasswordMax}" autocomplete="${post ? 'current-password' : 'new-password'}"`);
  const widget = siteKey
    ? `<div class="cf-turnstile" data-sitekey="${esc(siteKey)}" data-action="${challengeAction}"></div>` : '';
  const honeypot = action === 'new'
    ? '<div hidden><label>웹사이트<input name="company_website" type="text" tabindex="-1" autocomplete="off"></label></div>' : '';
  return simplePage(title, `<form class="guide-card edit-form" method="post" action="${target}">
    ${reviewMessage(feedback, true)}${csrfInput(session)}
    ${editing ? hidden('version', fields.version ?? post.updated_at) : ''}
    ${deleting ? `<p>‘${esc(post.title)}’ 후기를 삭제합니다.</p>` : `
      ${field('닉네임', 'author', fields.author, 'required maxlength="30" autocomplete="nickname"')}
      ${field('제목', 'title', fields.title, 'required maxlength="100"')}
      ${area('후기 내용', 'body', fields.body, 'required maxlength="3000"')}
    `}
    ${password}
    ${action === 'new' ? `<p class="card-detail">비밀번호는 ${reviewPasswordMin}자 이상으로 설정해 주세요. 글을 수정하거나 삭제할 때 필요합니다.</p>` : ''}
    ${honeypot}${widget}
    <div class="post-actions">${button(deleting ? '후기 삭제' : editing ? '변경 저장' : '후기 등록')}
    <a class="button outline" href="${back}">취소</a></div>
    ${action === 'new' ? '<p><a class="text-link" href="/privacy">개인정보 안내</a></p>' : ''}
  </form>`, { noindex: true, turnstile: Boolean(siteKey) });
}

export function postPage(post, { canManage = false, message } = {}) {
  const gallery = photos(post).map((photo, index) => image(photo, `${post.title} 사진 ${index + 1}`, true)).join('');
  const author = ['review', 'gallery', 'notice'].includes(post.kind)
    ? `<p class="card-detail">${[post.author, date(post.created_at)].filter(Boolean).map(esc).join(' · ')}</p>` : '';
  const details = post.details ? `<p class="post-body card-detail">${esc(post.details)}</p>` : '';
  const back = `<a class="text-link" href="${urls[post.kind]}">${groups[post.kind]} 목록</a>`;
  const manage = canManage
    ? `<a class="button outline" href="/reviews/${post.id}/edit">수정</a>
       <a class="button outline" href="/reviews/${post.id}/delete">삭제</a>` : '';
  const body = `${reviewMessage(message)}${author}${details}${post.body ? `<p class="post-body">${esc(post.body)}</p>` : ''}
    ${gallery ? `<div class="photo-grid">${gallery}</div>` : ''}
    <div class="post-actions">${back}${manage}</div>`;
  if (post.kind === 'room') {
    return shell({
      title: post.title, description: post.body,
      main: `<section class="page-hero"><img src="${esc(cover(post))}" alt="${esc(post.title)} 객실">
        <div class="page-hero-content"><h1>${esc(post.title)}</h1></div>
      </section><section class="section room-content">
        <div class="post-actions">${bookingButton(reservation, '실시간 예약')}
        <a class="button outline" href="tel:${legacySite.phone}">전화 문의</a></div>${body}</section>`,
    });
  }
  return simplePage(post.title, body, { description: post.body.slice(0, 150) });
}

export function adminLogin(session, message, enabled) {
  return simplePage('관리자 로그인', enabled ? `<form method="post" action="/admin/login" class="guide-card edit-form login-form">
    ${csrfInput(session)}
    ${message ? `<p class="form-note" role="alert">${esc(message)}</p>` : ''}
    ${field('아이디', 'username', '', 'required maxlength="100" autocomplete="username"')}
    ${field('비밀번호', 'password', '', 'type="password" required maxlength="256" autocomplete="current-password"')}
    ${button('로그인')}</form>` : '<p>관리자 계정 설정이 필요합니다.</p>', { noindex: true });
}

export function adminList(session, kind, posts, navigation, archived, message) {
  const rows = posts.map((post) => `<li class="admin-row">
    <div><strong>${esc(post.title)}</strong><span class="card-detail">${date(post.created_at)} ${esc(post.author)}</span>
    ${post.kind === 'review' ? `<p class="post-preview">${esc(post.body.slice(0, 180))}</p>` : ''}</div>
    <div class="post-actions">
      ${archived ? '' : `<a class="button outline" href="${postUrl(post)}">공개 글</a>`}
      ${!archived && kind !== 'review' ? `<a class="button outline" href="/admin/edit/${post.id}">수정</a>` : ''}
      <form method="post" action="/admin/posts/${post.id}/${archived ? 'restore' : 'delete'}">
        ${csrfInput(session)}${button(archived ? '복원' : '삭제', 'outline')}
      </form>
    </div></li>`).join('');
  return simplePage('사이트 관리', `
    <nav class="admin-tabs" aria-label="글 분류">${Object.entries(groups).map(([key, label]) =>
      `<a href="/admin?kind=${key}" ${key === kind ? 'aria-current="page"' : ''}>${label}</a>`).join('')}</nav>
    <div class="post-actions admin-actions">
      ${!archived && kind !== 'review' ? `<a class="button primary" href="/admin/new?kind=${kind}">글 추가</a>` : ''}
      <a class="button outline" href="/admin?kind=${kind}${archived ? '' : '&amp;deleted=1'}">${archived ? '공개 글 보기' : '삭제한 글 보기'}</a>
      <form method="post" action="/logout">${csrfInput(session)}${button('로그아웃', 'outline')}</form>
    </div>
    ${message ? `<p class="form-note" role="status">${esc(message)}</p>` : ''}
    <ul class="admin-list">${rows}</ul>${rows ? navigation : '<p class="empty-state">글이 없습니다.</p>'}`, { noindex: true });
}

export function editor(session, kind, post, message = '') {
  const pictures = post ? photos(post) : [];
  const title = groups[kind] + (post ? ' 수정' : ' 추가');
  function imageControl(path, index) {
    return `<div class="editor-photo">${image(path, '현재 사진 ' + (index + 1))}
      <label><input type="checkbox" name="remove" value="${index}"> 사진 삭제</label>
      <label>순서 <input type="number" name="order" min="1" max="100" value="${index + 1}" required></label></div>`;
  }
  return simplePage(title, `<form method="post" enctype="multipart/form-data" class="guide-card edit-form" action="/admin/save${post ? '/' + post.id : ''}">
    ${csrfInput(session)}${hidden('kind', kind)}${post ? hidden('version', post.updated_at) : ''}
    ${message ? `<p class="form-note" role="alert">${esc(message)}</p>` : ''}
    ${field('제목', 'title', post?.title, 'required maxlength="120"')}
    ${area('본문', 'body', post?.body, 'maxlength="16000"')}
    ${kind === 'room' ? area('위치 · 구조 · 전망', 'details', post?.details, 'maxlength="1000"') : ''}
    <label>사진 추가<input type="file" name="photos" accept="image/jpeg,image/png,image/webp" multiple></label>
    <p class="card-detail">한 번에 최대 8장 · 사진당 최대 10 MB. 첫 사진이 대표 사진으로 표시됩니다.</p>
    ${pictures.length ? `<div class="editor-photos">${pictures.map(imageControl).join('')}</div>` : ''}
    <div class="post-actions">${button('저장')} <a class="button outline" href="/admin?kind=${kind}">목록</a></div>
    </form>`, { noindex: true });
}
