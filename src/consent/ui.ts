import type { Category, ConsentCategory, ConsentConfig, Lang, LocalUrl } from '../contract.js';
import { CATEGORIES } from './store.js';
import { STYLE } from './style.js';
import { TEXTS, langOf, type TextKey } from './texts.js';

export interface Actions {
  /** The visitor's answer: exactly these categories. */
  choose(granted: ConsentCategory[]): void;
  /** What is granted right now. */
  granted(): ConsentCategory[];
  decided(): boolean;
  /** The visitor closed the note of a site that asks nothing. */
  informed(): void;
}

type Child = Node | string | false | undefined;

function h<K extends keyof HTMLElementTagNameMap>(tag: K, attributes: Record<string, string | boolean | undefined>, ...children: Child[]): HTMLElementTagNameMap[K] {
  const element = document.createElement(tag);
  for (const [name, value] of Object.entries(attributes)) if (value !== undefined && value !== false) element.setAttribute(name, value === true ? '' : value);
  element.append(...children.filter((child): child is Node | string => !!child));
  return element;
}

/**
 * The path of an address, told apart as loosely as a visitor would: without the host, without
 * capitals, and without a slash, "index.html" or ".html" at the end. Leaning towards "the same
 * page" is the safe side: a page that is taken for a legal text is not locked.
 */
function pathOf(address: string): string | null {
  try {
    // "en/privacy" means "/en/privacy". An address that starts with "#" or "?" means this page.
    const full = /^([a-z][a-z0-9+.-]*:|[/#?.])/i.test(address) ? address : `/${address}`;
    return decodeURI(new URL(full, location.href).pathname)
      .toLowerCase()
      .replace(/\/index\.(html?|php)$/, '')
      .replace(/\.(html?|php)$/, '')
      .replace(/\/+$/, '');
  } catch {
    return null;
  }
}

/** A dialog the browser knows. Safari before 15.4 and Firefox before 98 have no such element. */
const isDialog = (element: Element | undefined): element is HTMLDialogElement => typeof HTMLDialogElement === 'function' && element instanceof HTMLDialogElement;

/** Every address behind a setting that can hold one per language. */
const everyUrl = (value: LocalUrl | undefined): string[] => (typeof value === 'object' ? (Object.values(value) as string[]) : value ? [value] : []);

/** What the settings show when they are drawn again in the other language. */
interface Redraw {
  ticked: ConsentCategory[];
  opener: Element | null;
  cameFromBanner: boolean;
}

export class Dialogs {
  private readonly host = document.createElement('keksdose-consent');
  private readonly root = this.host.attachShadow({ mode: 'open' });
  /** The language the visitor switched to on this page, if any. It is not stored: that would need consent. */
  private chosen: Lang | null = null;
  private readonly offered: ConsentCategory[];
  /** The first layer: a dialog that locks the page, or a bar that does not. */
  private banner: HTMLElement | undefined;
  private dialog: HTMLDialogElement | undefined;
  /** What had the focus when a visitor opened the note, to give it back. */
  private opener: HTMLElement | null = null;
  /** Rules for the page around: no scrolling behind a dialog, room below a bar. */
  private page: CSSStyleSheet | undefined;
  /** Keeps the page from jumping sideways while its scrollbar is gone. Set while a dialog is open. */
  private gutter: string | undefined;
  private readonly resize = new ResizeObserver(() => this.fitPage());
  /** The last two clicks anywhere on the page, the newest last. See echo(). */
  private clicks: Array<MouseEvent | undefined> = [undefined, undefined];
  /** When the banner last came back. See lost. */
  private returns: number[] = [];
  /**
   * A site that swaps or empties its body (Turbo, htmx, a framework that clears what it did not
   * render) takes the banner along, without a word to the dialog. Then it comes back. A script that
   * takes it out on purpose, every time (a banner remover, a framework that guards its body), would
   * fight it for ever and hang the tab: after three returns within a second it stays away, the page
   * is free and everything stays refused, as when something hides it.
   */
  private readonly lost = new MutationObserver(() => {
    if (this.host.isConnected || !document.body || !(this.banner || this.dialog)) return;
    this.closeAll();
    const now = Date.now();
    this.returns = [...this.returns.filter((time) => now - time < 1000), now];
    if (this.returns.length > 3) return this.lost.disconnect();
    if (!this.offered.length) this.showInfo(false);
    else if (!this.actions.decided()) this.showBanner(false);
  });

  /**
   * The language to speak: the visitor's own choice on this page, else the language the page
   * declares for its content, as far as the site offers it. A site with one root layout says
   * `lang="en"` on `<html>` for every page and marks a German page on its `<main>`, so the
   * content's `lang` comes first, then `<html lang>`. Read each time something is drawn, so that
   * it follows a page that changed without loading.
   */
  private get lang(): Lang {
    const declared = document.querySelector('main')?.closest('[lang]')?.getAttribute('lang') ?? document.documentElement.lang;
    const { languages } = this.config;
    return this.chosen ?? langOf(declared, languages?.length ? languages : undefined);
  }

  /**
   * The note lies over the page, and a link at the foot of a fixed sidebar cannot be scrolled free. While
   * the keyboard is on something under it, the note is not seen. It stays where it is for the Tab key and
   * for a screen reader, and it is back as soon as the focus goes on.
   */
  private readonly aside = () => {
    const at = document.activeElement as HTMLElement | null;
    if (!this.banner) return;
    const card = this.banner.getBoundingClientRect();
    const it = at?.getBoundingClientRect();
    const under = !!at && !!it && at.tabIndex >= 0 && at.matches(':focus-visible') && it.right > card.left && it.left < card.right && it.bottom > card.top && it.top < card.bottom;
    this.banner.toggleAttribute('data-aside', under);
  };

  constructor(
    private readonly config: ConsentConfig,
    private readonly actions: Actions,
  ) {
    this.offered = CATEGORIES.filter((category) => config.categories.includes(category));
    try {
      // Not subject to a content security policy that forbids inline styles.
      const sheet = new CSSStyleSheet();
      sheet.replaceSync(STYLE);
      this.root.adoptedStyleSheets = [sheet];
    } catch {
      this.root.append(h('style', {}, STYLE));
    }
    // A site that changes pages without loading: the first layer follows to the new page.
    const moved = () => {
      if (!this.banner || (this.locks() === isDialog(this.banner) && this.host.lang === this.lang)) return;
      this.removeBanner();
      if (this.offered.length) this.showBanner();
      else this.showInfo(false);
    };
    if (!this.offered.length) for (const type of ['focusin', 'focusout', 'scroll']) addEventListener(type, this.aside, { capture: true, passive: true });
    // A page can also change its language and stay where it is.
    new MutationObserver(moved).observe(document.documentElement, { attributeFilter: ['lang'] });
    addEventListener('popstate', moved);
    const navigation = (window as unknown as { navigation?: EventTarget }).navigation;
    if (navigation) navigation.addEventListener('currententrychange', moved);
    else {
      // A browser without the Navigation API says nothing when a script changes the address.
      // So listen in on the two calls that do it.
      for (const name of ['pushState', 'replaceState'] as const) {
        const original = history[name];
        history[name] = function (this: History, ...args: Parameters<History['pushState']>) {
          original.apply(this, args);
          moved();
        };
      }
    }
    addEventListener('click', (event) => (this.clicks = [this.clicks[1], event]), true);
  }

  /**
   * True for the second click of a double click. The first one opened what is now under the
   * pointer, so the second was aimed at something else and is not an answer.
   */
  private echo(event: MouseEvent): boolean {
    const before = this.clicks[0];
    const sameSpot = !!before && event.timeStamp - before.timeStamp < 500 && Math.hypot(event.clientX - before.clientX, event.clientY - before.clientY) < 30;
    // A click from the keyboard has no count and no place.
    return event.detail > 1 || (event.detail === 1 && sameSpot);
  }

  /**
   * Whether the first layer locks this page. Never on the privacy notice, the imprint and the
   * pages the config sets free: a banner must not stand between a visitor and these texts.
   */
  private locks(): boolean {
    // Nobody has to answer a note.
    if (!this.offered.length) return false;
    const { layout, openPages = [] } = this.config;
    // In every language: who reads German may open the English page, and the other way round.
    const privacy = everyUrl(this.config.privacyUrl);
    const imprint = everyUrl(this.config.imprintUrl);
    // An old browser has no dialog that could lock anything.
    if (layout === 'bar' || typeof HTMLDialogElement !== 'function' || !HTMLDialogElement.prototype.showModal) return false;
    // Unless the site insists: no lock without knowing both pages that have to stay free.
    if (!layout && !(privacy.length && imprint.length)) return false;
    const here = pathOf(location.href);
    return ![...privacy, ...imprint, ...openPages].some((address) => {
      if (!address || here === null) return !!address;
      // "/terms/*" sets everything below free.
      const below = address.endsWith('*');
      const path = pathOf(below ? address.slice(0, -1) : address);
      return path !== null && (below ? here.startsWith(path) : here === path);
    });
  }

  private t(key: TextKey, n?: number): string {
    const { lang } = this;
    // The last one is for a config written by hand. The generated one never offers a language with a gap.
    return (this.config.texts?.[lang]?.[key] ?? (TEXTS[lang] ?? TEXTS.en)[key]).replace('{n}', String(n));
  }

  private attach(): void {
    // First in the page, so that the banner comes first for the keyboard and for screen readers.
    // A note asks nothing, so it comes after the page.
    if (!this.host.isConnected) document.body[this.offered.length ? 'prepend' : 'append'](this.host);
    this.lost.observe(document.documentElement, { childList: true, subtree: true });
  }

  private vendors(category: Category): string[] {
    return [...new Set(this.config.items.filter((item) => item.category === category && item.vendor).map((item) => item.vendor!))];
  }

  private answer(name: string, text: TextKey, granted: () => ConsentCategory[]): HTMLButtonElement {
    const button = h('button', { type: 'button', class: 'answer', 'data-keksdose': name }, this.t(text));
    button.onclick = (event) => {
      if (this.echo(event)) return;
      this.closeAll();
      this.actions.choose(granted());
    };
    return button;
  }

  private answers(...more: HTMLElement[]): HTMLElement {
    return h('div', { class: 'actions' }, this.answer('reject-all', 'reject', () => []), this.answer('accept-all', 'accept', () => this.offered), ...more);
  }

  private link(which: 'privacy' | 'imprint'): Child {
    const value = which === 'privacy' ? this.config.privacyUrl : this.config.imprintUrl;
    const given = typeof value === 'object' ? (value[this.lang] ?? everyUrl(value)[0]) : value;
    // A bare "datenschutz" is the page at the root, as locks() reads it, not one below the current page.
    const address = given && !/^([a-z][a-z0-9+.-]*:|[/#?.])/i.test(given) ? `/${given}` : given;
    return !!address && h('a', { href: address }, this.t(which));
  }

  /** "Powered by Keksdose 🍪", when the site asks for it. The cookie is decoration for a screen reader. */
  private credit(): Child {
    const wanted = this.config.credit;
    if (!wanted) return false;
    const cookie = h('span', { 'aria-hidden': 'true' }, '🍪');
    const name: Child[] = ['Keksdose ', cookie];
    const brand = typeof wanted === 'object' ? h('a', { href: wanted.url, target: '_blank', rel: 'noopener noreferrer' }, ...name, h('span', { class: 'sr' }, ` ${this.t('newTab')}`)) : h('span', {}, ...name);
    return h('p', { class: 'credit', 'data-keksdose': 'credit' }, `${this.t('credit')} `, brand);
  }

  /** "English" on a German banner, "Deutsch" on an English one. Nothing is stored for it: that would need a choice first. */
  private languageSwitch(redraw: () => void): Child[] {
    return (this.config.languages ?? [])
      .filter((lang) => lang !== this.lang)
      .map((other) => {
        const button = h('button', { type: 'button', class: 'link', lang: other, 'data-keksdose': 'language' }, (TEXTS[other] ?? this.config.texts?.[other])?.language ?? other);
        button.onclick = (event) => {
          if (this.echo(event)) return;
          this.chosen = other;
          this.host.lang = other;
          redraw();
          this.root.querySelector<HTMLElement>('[data-keksdose=language]')?.focus();
        };
        return button;
      });
  }

  /**
   * Shows a dialog over the page. The page behind it cannot be used, and the keyboard stays
   * inside. `escape` is what the Escape key does. The dialog never closes by itself: closing
   * would look like an answer.
   */
  private open(dialog: HTMLDialogElement, title: HTMLElement, escape: () => void): void {
    const show = () => {
      // Without a dialog of its own the browser shows the element like any other: the settings then
      // sit where the bar sits, and the page stays usable.
      if (typeof dialog.showModal === 'function') dialog.showModal();
      else {
        dialog.classList.add('loose');
        dialog.setAttribute('open', '');
      }
      title.focus();
    };
    dialog.oncancel = (event) => {
      event.preventDefault();
      escape();
    };
    dialog.onkeydown = (event) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        escape();
      }
      if (event.key !== 'Tab') return;
      // The dialog moves the focus itself, in the order of the page. Safari's Tab skips buttons,
      // links and checkboxes unless a visitor changed a setting; it would never reach an answer and
      // would leave the dialog. What is folded away has no box and is skipped.
      const stops = [...dialog.querySelectorAll<HTMLElement>('button,a[href],summary,input:not(:disabled)')].filter((stop) => stop.getClientRects().length > 0);
      if (!stops.length) return;
      event.preventDefault();
      // After a click next to the card the focus is on the dialog itself, or on its title.
      const at = stops.indexOf(this.root.activeElement as HTMLElement);
      const next = at < 0 ? (event.shiftKey ? stops.length - 1 : 0) : (at + (event.shiftKey ? -1 : 1) + stops.length) % stops.length;
      stops[next]!.focus();
    };
    // A browser can still close it: a second Escape in a row, the back gesture on a phone.
    dialog.onclose = () => {
      if (dialog === this.dialog) escape();
      else if (dialog === this.banner) show();
    };
    this.root.append(dialog);
    show();
    this.fitPage();
    // A content blocker may hide cookie banners. Then nothing is on the screen, and the page
    // must not stay locked behind something nobody can see. Everything stays denied.
    requestAnimationFrame(() => {
      if ((dialog === this.banner || dialog === this.dialog) && !dialog.getClientRects().length) this.closeAll();
    });
  }

  // -------------------------------------------------------------- first layer

  showBanner(enter = true): void {
    if (this.banner || this.dialog || !this.offered.length) return;
    this.attach();
    this.host.lang = this.lang;
    const all = new Set(this.offered.flatMap((category) => this.vendors(category)));
    const settings = h('button', { type: 'button', class: 'link', 'data-keksdose': 'settings' }, this.t('settings'));
    settings.onclick = () => this.openSettings();
    const note = this.t('note');
    const title = h('h2', { id: 'title', tabindex: '-1' }, this.t('title'));
    const language = this.languageSwitch(() => {
      this.removeBanner();
      this.showBanner(false);
    });

    const parts = [
      h(
        'div',
        { class: 'text' },
        h('div', { class: 'top' }, title, ...language),
        h('p', {}, this.t('intro')),
        h(
          'ul',
          { class: 'why' },
          ...this.offered.map((category) => {
            const names = this.vendors(category);
            const shown = names.length > 4 ? [...names.slice(0, 3), this.t('more', names.length - 3)] : names;
            return h('li', {}, h('div', {}, h('b', {}, this.t(category)), !!shown.length && h('span', {}, ` · ${shown.join(', ')}`)), h('span', {}, this.t(`${category}Purpose`)));
          }),
        ),
        !!note && h('p', {}, note),
        h('p', { class: 'fine' }, [all.size ? this.t('vendors', all.size) : '', this.t('withdraw')].filter(Boolean).join(' ')),
      ),
      this.answers(),
      h('div', { class: 'foot' }, settings, this.link('privacy'), this.link('imprint')),
    ];
    const attributes = { 'data-keksdose': 'banner', 'aria-labelledby': 'title', class: enter ? 'card enter' : 'card' };

    if (this.locks()) {
      // The browser may know how to keep a dialog from closing. Where it does not, open() brings it back.
      const dialog = h('dialog', { ...attributes, role: 'dialog', 'aria-modal': 'true', closedby: 'none' }, ...parts, this.credit());
      this.banner = dialog;
      // Escape is no answer, and no way around the question.
      this.open(dialog, title, () => {});
    } else {
      this.banner = h('section', { ...attributes, role: 'region' }, ...parts);
      this.root.append(this.banner);
      this.fitPage();
      this.resize.observe(this.banner);
    }
  }

  // -------------------------------------------------------------- the note of a site that asks nothing

  /** What is stored and why, and one button. It never locks the page and never takes the focus by itself. The single items are folded, so that the card covers little of a phone. */
  showInfo(enter = true): void {
    if (this.banner) return;
    this.attach();
    this.host.lang = this.lang;
    const purposes = [...new Set(this.config.items.map(({ purpose }) => purpose?.[this.lang]).filter((text) => !!text))];
    const close = h('button', { type: 'button', class: 'answer', 'data-keksdose': 'close-info' }, this.t('infoClose'));
    close.onclick = () => this.closeInfo();
    this.banner = h(
      'section',
      { 'data-keksdose': 'info', role: 'region', 'aria-labelledby': 'title', class: enter ? 'card enter' : 'card' },
      h('div', { class: 'text' }, h('h2', { id: 'title', tabindex: '-1' }, this.t('infoTitle')), h('p', {}, this.t('infoIntro')), h('details', {}, h('summary', {}, `${this.t('details')} (${purposes.length})`), h('ul', {}, ...purposes.map((purpose) => h('li', {}, purpose!))))),
      h('div', { class: 'actions' }, close),
      h('div', { class: 'foot' }, this.link('privacy'), this.link('imprint')),
    );
    this.banner.onkeydown = (event) => {
      if (event.key === 'Escape') this.closeInfo();
    };
    this.root.append(this.banner);
    this.fitPage();
    this.resize.observe(this.banner);
  }

  /** A visitor asked for it, so the focus goes there. */
  openInfo(): void {
    this.opener = document.activeElement as HTMLElement | null;
    this.showInfo();
    this.root.getElementById('title')?.focus();
  }

  closeInfo(): void {
    if (!this.banner || this.offered.length) return;
    this.closeAll();
    this.actions.informed();
    this.opener?.focus?.();
    this.opener = null;
  }

  /** No scrolling behind a dialog. Below a bar, room so that the end of the page can be scrolled free: the imprint link is usually there. */
  private fitPage(): void {
    if (!this.banner && !this.dialog) this.lost.disconnect();
    const locked = !!this.root.querySelector('dialog');
    const height = locked ? 0 : this.host.offsetHeight;
    if (!locked) this.gutter = undefined;
    else this.gutter ??= innerWidth > document.documentElement.clientWidth ? 'scrollbar-gutter:stable!important;' : '';
    try {
      if (!this.page) {
        this.page = new CSSStyleSheet();
        document.adoptedStyleSheets = [...document.adoptedStyleSheets, this.page];
      }
      this.page.replaceSync(
        locked
          ? `@media screen{html{${this.gutter}overflow:hidden!important}}`
          : height
            ? // A note steps aside (see aside), so a site that keeps room of its own below a focused element keeps it.
              `html{padding-bottom:${height}px!important}${this.offered.length ? 'html' : ':where(html)'}{scroll-padding-bottom:${height}px${this.offered.length ? '!important' : ''}}@media print{html{padding-bottom:0!important}}`
            : '',
      );
    } catch {
      /* an older browser: the page scrolls behind a dialog, and a bar covers the end of the page until there is an answer */
    }
  }

  // -------------------------------------------------------------- settings

  openSettings(again?: Redraw): void {
    if (this.dialog) return;
    this.attach();
    this.host.lang = this.lang;
    const opener = again ? again.opener : document.activeElement;
    // One set of buttons at a time.
    const cameFromBanner = again?.cameFromBanner ?? !!this.banner;
    // From one dialog to the next nothing slides in: the dimmed page stays as it is.
    const swap = !!again || isDialog(this.banner);
    this.removeBanner();

    const granted = again?.ticked ?? this.actions.granted();
    const boxes = new Map<ConsentCategory, HTMLInputElement>();
    const title = h('h2', { id: 'title', tabindex: '-1' }, this.t('dialogTitle'));
    const close = h('button', { type: 'button', class: 'x', 'aria-label': this.t('close') }, '×');
    const ticked = () => this.offered.filter((category) => boxes.get(category)!.checked);
    const save = this.answer('save', 'save', ticked);
    const language = this.languageSwitch(() => {
      const state = { ticked: ticked(), opener, cameFromBanner };
      this.closeAll();
      this.openSettings(state);
    });

    const row = (category: 'necessary' | ConsentCategory) => {
      const fixed = category === 'necessary';
      const box = h('input', { type: 'checkbox', 'data-keksdose-category': category, 'aria-describedby': `about-${category}`, checked: fixed || granted.includes(category), disabled: fixed });
      if (!fixed) boxes.set(category, box);
      const items = this.config.items.filter((item) => item.category === category);
      return h(
        'div',
        { class: 'category' },
        h('label', {}, box, h('span', {}, this.t(category), fixed && h('small', {}, ` (${this.t('always')})`))),
        h('p', { id: `about-${category}` }, this.t(`${category}Purpose`)),
        !!items.length &&
          h(
            'details',
            {},
            h('summary', {}, `${this.t('details')} (${items.length})`),
            h(
              'ul',
              {},
              ...items.map((item) => {
                const text = (value?: Partial<Record<Lang, string>>) => value?.[this.lang];
                const facts = [item.vendor, item.domain, text(item.lifetime)].filter(Boolean).join(' · ');
                const purpose = text(item.purpose);
                return h('li', {}, h('code', {}, item.pattern), !!facts && ` ${facts}`, !!purpose && h('small', {}, h('br', {}), purpose));
              }),
            ),
          ),
      );
    };

    const note = this.t('note');
    const dialog = h(
      'dialog',
      { 'data-keksdose': 'dialog', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'title', class: swap ? 'card' : 'card enter' },
      h('div', { class: 'head' }, title, ...language, close),
      h('div', { class: 'text' }, h('p', {}, note, note && ' ', this.t('withdraw'), ' ', this.link('privacy'), !!this.config.privacyUrl && !!this.config.imprintUrl && ' · ', this.link('imprint')), row('necessary'), ...this.offered.map(row)),
      this.answers(save),
      this.credit(),
    );
    this.dialog = dialog;

    const leave = () => {
      if (dialog !== this.dialog) return;
      this.closeAll();
      if (!this.actions.decided()) this.showBanner(!swap);
      const back = cameFromBanner ? this.banner?.querySelector<HTMLElement>('[data-keksdose=settings]') : (opener as HTMLElement | null);
      back?.focus?.();
    };
    close.onclick = leave;
    // Escape closes the settings. It is not an answer.
    this.open(dialog, title, leave);
  }

  // -------------------------------------------------------------- away

  private removeBanner(): void {
    const banner = this.banner;
    if (!banner) return;
    // Forgotten first, so that closing it does not bring it back.
    this.banner = undefined;
    this.resize.disconnect();
    if (isDialog(banner)) banner.close();
    banner.remove();
    this.fitPage();
  }

  closeAll(): void {
    this.removeBanner();
    const dialog = this.dialog;
    this.dialog = undefined;
    // Closing gives the focus back to whatever had it before.
    if (typeof dialog?.close === 'function') dialog.close();
    dialog?.remove();
    this.fitPage();
  }
}
