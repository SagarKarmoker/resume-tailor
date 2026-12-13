import { XMLParser } from "fast-xml-parser";

/**
 * Minimal OOXML access layer.
 *
 * fast-xml-parser runs in `preserveOrder` mode: every element is a wrapper
 * `{ "w:p": [children], ":@": { attributes } }`. These helpers are the only place that
 * assumes that shape; nothing here tries to be a general XML library.
 */
export type Wrapper = Record<string, unknown>;

const parser = new XMLParser({
  preserveOrder: true,
  ignoreAttributes: false,
  attributeNamePrefix: "@_",
  trimValues: false,
  parseTagValue: false,
  parseAttributeValue: false,
  processEntities: true,
  allowBooleanAttributes: true,
});

export function parseXml(xml: string): Wrapper[] {
  return parser.parse(xml) as Wrapper[];
}

export function isWrapper(value: unknown): value is Wrapper {
  return typeof value === "object" && value !== null;
}

/** The element name of a wrapper, e.g. `"w:p"`. Text and attribute holders return undefined. */
export function tagOf(wrapper: Wrapper): string | undefined {
  for (const key of Object.keys(wrapper)) {
    if (key !== ":@" && key !== "#text") return key;
  }
  return undefined;
}

export function hasTag(wrapper: Wrapper | undefined, tag: string): boolean {
  return wrapper !== undefined && tagOf(wrapper) === tag;
}

/** Children of an element, each tagged with its own element name, in document order. */
export function entries(element: Wrapper | undefined): { tag: string; node: Wrapper }[] {
  if (element === undefined) return [];
  const tag = tagOf(element);
  if (tag === undefined) return [];
  const value = element[tag];
  if (!Array.isArray(value)) return [];

  const result: { tag: string; node: Wrapper }[] = [];
  for (const child of value) {
    if (!isWrapper(child)) continue;
    const childTag = tagOf(child);
    if (childTag === undefined) continue;
    result.push({ tag: childTag, node: child });
  }
  return result;
}

export function childrenOf(element: Wrapper | undefined, tag: string): Wrapper[] {
  return entries(element)
    .filter((entry) => entry.tag === tag)
    .map((entry) => entry.node);
}

export function attr(element: Wrapper | undefined, name: string): string | undefined {
  if (element === undefined) return undefined;
  const attributes = element[":@"];
  if (!isWrapper(attributes)) return undefined;
  const value = attributes[`@_${name}`];
  if (typeof value === "string") return value;
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  return undefined;
}

/** All descendant text of an element, including nested runs and hyperlinks. */
export function textOf(element: Wrapper): string {
  const direct = element["#text"];
  if (typeof direct === "string") return direct;

  let output = "";
  for (const [key, value] of Object.entries(element)) {
    if (key === ":@" || !Array.isArray(value)) continue;
    for (const child of value) {
      if (isWrapper(child)) output += textOf(child);
    }
  }
  return output;
}

export function findDescendants(element: Wrapper, tag: string): Wrapper[] {
  const found: Wrapper[] = [];
  for (const entry of entries(element)) {
    if (entry.tag === tag) found.push(entry.node);
    found.push(...findDescendants(entry.node, tag));
  }
  return found;
}
