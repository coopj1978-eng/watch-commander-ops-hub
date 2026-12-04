// Small helpers over @xmldom/xmldom for reading and patching the XML inside
// Word and Excel files. Only the elements we change are touched, so a filled
// form keeps everything else (layout, styles, macros, images) exactly as it was.
import { DOMParser, XMLSerializer, type Document, type Element, type Node } from "@xmldom/xmldom";

export type { Document, Element, Node };

export const XML_NS = "http://www.w3.org/XML/1998/namespace";
const ELEMENT = 1;
const TEXT = 3;
const CDATA = 4;

/** Parses one part of the file; a part that isn't XML is a damaged file. */
export function parseXml(text: string): Document {
  return new DOMParser({
    onError: (level, msg) => {
      if (level !== "warning") throw new Error(`Damaged XML: ${msg}`);
    },
  }).parseFromString(text, "text/xml");
}

export function serializeXml(doc: Document): string {
  return new XMLSerializer().serializeToString(doc);
}

export const isElement = (n: Node | null | undefined): n is Element => !!n && n.nodeType === ELEMENT;

/** Child elements, optionally only those with this namespace and local name. */
export function kids(el: Element | Document, ns?: string, local?: string): Element[] {
  const out: Element[] = [];
  for (let n = el.firstChild; n; n = n.nextSibling) {
    if (!isElement(n)) continue;
    if (local && (n.localName !== local || n.namespaceURI !== ns)) continue;
    out.push(n);
  }
  return out;
}

export const kid = (el: Element | Document, ns: string, local: string): Element | null => kids(el, ns, local)[0] ?? null;

/** All descendant elements with this name, in document order. */
export function under(el: Element | Document, ns: string, local: string): Element[] {
  return Array.from(el.getElementsByTagNameNS(ns, local) as unknown as ArrayLike<Element>);
}

/** Is `el` the element `ns:local`? */
export const is = (el: Node | null | undefined, ns: string, local: string): el is Element =>
  isElement(el) && el.localName === local && el.namespaceURI === ns;

/** The nearest ancestor (not itself) with this name. */
export function ancestor(el: Node, ns: string, local: string, stopAt?: Node): Element | null {
  for (let p = el.parentNode; p && p !== stopAt; p = p.parentNode) if (is(p, ns, local)) return p;
  return null;
}

export const attr = (el: Element | null | undefined, ns: string, local: string): string | null =>
  el && el.hasAttributeNS(ns, local) ? el.getAttributeNS(ns, local) : null;

/** Sets an attribute in a namespace, keeping the prefix the file already uses. */
export function setAttr(el: Element, ns: string, local: string, value: string) {
  const existing = el.getAttributeNodeNS(ns, local);
  if (existing) { existing.value = value; return; }
  const prefix = ns === XML_NS ? "xml" : el.lookupPrefix(ns);
  el.setAttributeNS(ns, prefix ? `${prefix}:${local}` : local, value);
}

/** A new element in a namespace, using the prefix the file already uses for it. */
export function make(doc: Document, near: Element, ns: string, local: string): Element {
  const prefix = near.lookupPrefix(ns);
  return doc.createElementNS(ns, prefix ? `${prefix}:${local}` : local);
}

/** The text directly inside an element (its text and CDATA children). */
export function ownText(el: Element): string {
  let s = "";
  for (let n = el.firstChild; n; n = n.nextSibling) if (n.nodeType === TEXT || n.nodeType === CDATA) s += n.nodeValue ?? "";
  return s;
}

export function setOwnText(el: Element, text: string) {
  while (el.firstChild) el.removeChild(el.firstChild);
  el.appendChild(el.ownerDocument!.createTextNode(text));
}

export function remove(el: Node) {
  el.parentNode?.removeChild(el);
}

export function insertAfter(el: Node, after: Node) {
  after.parentNode!.insertBefore(el, after.nextSibling);
}
