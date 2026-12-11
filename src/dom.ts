// Маленький слой над DOM: создание элементов и «морфинг» — обновление уже нарисованного
// дерева на месте, чтобы не терялись фокус, прокрутка и CSS-переходы.

export type Child = Node | string | number | false | null | undefined | Child[];
export type Props = Record<string, unknown>;

type Managed = Element & {
  __on?: Record<string, unknown>;
  __value?: string;
  __checked?: boolean;
};

const SVG_NS = 'http://www.w3.org/2000/svg';

function append(parent: Node, child: Child): void {
  if (child === false || child === null || child === undefined) return;
  if (Array.isArray(child)) {
    for (const c of child) append(parent, c);
  } else {
    parent.appendChild(child instanceof Node ? child : document.createTextNode(String(child)));
  }
}

function apply<E extends Element>(element: E, props: Props, children: Child[]): E {
  const el = element as E & Managed;
  append(el, children);
  for (const [name, value] of Object.entries(props)) {
    if (value === undefined || value === null || value === false) continue;
    if (name.startsWith('on')) {
      (el.__on ??= {})[name] = value;
      (el as unknown as Record<string, unknown>)[name] = value;
    } else if (name === 'value') {
      el.__value = String(value);
      (el as unknown as HTMLInputElement).value = el.__value;
    } else if (name === 'checked') {
      el.__checked = true;
      (el as unknown as HTMLInputElement).checked = true;
    } else if (name === 'key') {
      el.setAttribute('data-key', String(value));
    } else {
      el.setAttribute(name, value === true ? '' : String(value));
    }
  }
  return el;
}

export function h(tag: string, props: Props | null = null, ...children: Child[]): HTMLElement {
  return apply(document.createElement(tag), props ?? {}, children);
}

export function svg(tag: string, props: Props | null = null, ...children: Child[]): SVGElement {
  return apply(document.createElementNS(SVG_NS, tag) as SVGElement, props ?? {}, children);
}

const sameKind = (a: Node, b: Node): boolean => {
  if (a.nodeType !== b.nodeType || a.nodeName !== b.nodeName) return false;
  if (!(a instanceof Element) || !(b instanceof Element)) return true;
  return a.getAttribute('data-key') === b.getAttribute('data-key');
};

function morphElement(from: Element & Managed, to: Element & Managed): void {
  for (const { name } of [...from.attributes]) {
    if (!to.hasAttribute(name)) from.removeAttribute(name);
  }
  for (const { name, value } of [...to.attributes]) {
    if (from.getAttribute(name) !== value) from.setAttribute(name, value);
  }
  const target = from as unknown as Record<string, unknown>;
  for (const name of Object.keys(from.__on ?? {})) target[name] = null;
  for (const [name, handler] of Object.entries(to.__on ?? {})) target[name] = handler;
  from.__on = to.__on;

  morphChildren(from, to);

  // Значение поля меняется, только когда изменилось состояние, — набранный текст не затирается.
  if (to.__value !== undefined && to.__value !== from.__value) {
    (from as unknown as HTMLInputElement).value = to.__value;
  }
  from.__value = to.__value;
  if (from instanceof HTMLInputElement && (from.type === 'checkbox' || from.type === 'radio')) {
    from.checked = to.__checked === true;
  }
}

export function morphChildren(from: Node, to: Node): void {
  const keyed = new Map<string, Element>();
  for (const child of from.childNodes) {
    if (child instanceof Element && child.hasAttribute('data-key')) {
      keyed.set(child.getAttribute('data-key') as string, child);
    }
  }
  let cursor = from.firstChild;
  for (const next of [...to.childNodes]) {
    const key = next instanceof Element ? next.getAttribute('data-key') : null;
    const match = key !== null ? (keyed.get(key) ?? null) : cursor;
    if (match && sameKind(match, next)) {
      if (match !== cursor) from.insertBefore(match, cursor);
      else cursor = cursor.nextSibling;
      if (match instanceof Element) morphElement(match, next as Element);
      else if (match.textContent !== next.textContent) match.textContent = next.textContent;
    } else {
      from.insertBefore(next, cursor);
    }
  }
  while (cursor) {
    const after: ChildNode | null = cursor.nextSibling;
    from.removeChild(cursor);
    cursor = after;
  }
}
