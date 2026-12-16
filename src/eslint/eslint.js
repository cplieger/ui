/**
 * An ESLint plugin that reports an app's source drawing outside the design
 * language or referencing the deferred notification ask.
 * JavaScript, since Node loads no TypeScript from node_modules.
 * @module
 */

/** @import { ESLint, Linter, Rule, Scope, SourceCode } from "eslint" */

import { isCodeLanguage } from "../testing/code-language.js";
import { ELEMENTS, ICONS, STYLE_PROPERTIES, SYSTEM_CLASSES } from "../testing/lists.gen.js";

/** @typedef {Rule.Node} Node */
/** @typedef {"class" | "whole"} Mode */

/** A value or markup text as its static strings and the expressions between them. */
/** @typedef {(string | Node)[]} Parts */
/** @typedef {{ node: Node, name: string }} Name */
/** @typedef {{ node: Node, names: Name[], html: boolean }} ElementSite */
/** @typedef {{ node: Node, name: string, tags: string[], present: boolean, read: (mode: Mode) => Name[] }} AttributeSite */

/** ESLint's types hold no JSX; these are the fields the rules read.
 *  @typedef {{ type: string, name: string }} JSXName
 *  @typedef {{ type: "JSXExpressionContainer", expression: Node | { type: "JSXEmptyExpression" } }} JSXContainer
 *  @typedef {{ type: string, name: JSXName, value: Node | JSXContainer | null }} JSXAttr
 *  @typedef {{ name: JSXName, attributes: JSXAttr[] }} JSXOpening */

/** The modules and export names of the element factories an app builds with. */
const FACTORIES = new Map([["@cplieger/reactive/dom", "el"]]);

const TRANSPARENT = new Set([
  "ChainExpression",
  "TSAsExpression",
  "TSNonNullExpression",
  "TSSatisfiesExpression",
  "TSTypeAssertion",
]);

/** `node` without the TypeScript and optional-chain wrappers that change no value. */
function unwrap(/** @type {Node} */ node) {
  let n = node;
  while (TRANSPARENT.has(n.type)) {
    n = /** @type {Node} */ (/** @type {{ expression: unknown }} */ (n).expression);
  }
  return n;
}

/** The text of a string literal or of a template with no `${…}`. */
function staticText(/** @type {Node | null | undefined} */ node) {
  if (node?.type === "Literal" && typeof node.value === "string") {
    return node.value;
  }
  if (node?.type === "TemplateLiteral" && node.expressions.length === 0) {
    return node.quasis[0]?.value.cooked ?? undefined;
  }
  return undefined;
}

/** The property a member expression names, when the source spells it. */
function memberName(/** @type {Node | null | undefined} */ node) {
  const n = node === null || node === undefined ? undefined : unwrap(node);
  if (n?.type !== "MemberExpression") {
    return undefined;
  }
  if (n.computed) {
    return staticText(/** @type {Node} */ (n.property));
  }
  return n.property.type === "Identifier" ? n.property.name : undefined;
}

/** The key an object literal's property names, when the source spells it. */
function keyName(/** @type {Node} */ node) {
  if (node.type !== "Property") {
    return undefined;
  }
  if (!node.computed && node.key.type === "Identifier") {
    return node.key.name;
  }
  return staticText(/** @type {Node} */ (node.key));
}

/** The callee's method name and receiver of a call like `x.add(…)`. */
function method(/** @type {Node & { type: "CallExpression" }} */ node) {
  const callee = unwrap(/** @type {Node} */ (node.callee));
  const name = memberName(callee);
  return callee.type === "MemberExpression" && name !== undefined
    ? { name, receiver: unwrap(/** @type {Node} */ (callee.object)) }
    : undefined;
}

/** A template's strings and expressions in source order. */
function templateParts(/** @type {Node & { type: "TemplateLiteral" }} */ t) {
  /** @type {Parts} */
  const parts = [];
  t.quasis.forEach((q, i) => {
    parts.push(q.value.cooked ?? "");
    const e = t.expressions[i];
    if (e !== undefined) {
      parts.push(/** @type {Node} */ (e));
    }
  });
  return parts;
}

/** HTML lower-cases an attribute's name: https://dom.spec.whatwg.org/#dom-element-setattribute
 *  `className` is the property `el()` and JSX write the class through. */
const attributeName = (/** @type {string} */ name) =>
  name === "className" ? "class" : name.toLowerCase();

/** The tags and attributes an HTML fragment's static text names, an
 *  expression standing for an opaque value, name or attribute. Comments
 *  and closing tags name nothing. */
function readMarkup(/** @type {Parts} */ parts) {
  /** @type {({ tag: string } | { tag: string | null, name: string, value: Parts })[]} */
  const out = [];
  let state = "text";
  /** @type {string | null} */
  let tag = "";
  /** @type {string | null} */
  let name = "";
  /** @type {Parts} */
  let value = [];
  let quote = "";
  let bang = "";
  const endTag = () => {
    if (tag !== null) {
      tag = tag.toLowerCase();
      out.push({ tag });
    }
  };
  const endAttribute = () => {
    if (name !== null && name !== "") {
      out.push({ tag, name: name.toLowerCase(), value });
    }
    name = "";
    value = [];
  };
  const push = (/** @type {string | Node} */ p) => {
    const last = value.at(-1);
    if (typeof p === "string" && typeof last === "string") {
      value[value.length - 1] = last + p;
    } else {
      value.push(p);
    }
  };
  for (const part of parts) {
    if (typeof part !== "string") {
      if (state === "open" || state === "tag") {
        tag = null;
        state = "tag";
      } else if (state === "name") {
        name = null;
      } else if (state === "after") {
        endAttribute();
        state = "in";
      } else if (state === "before" || state === "quoted" || state === "unquoted") {
        push(part);
        state = state === "before" ? "unquoted" : state;
      }
      continue;
    }
    for (const c of part) {
      const space = /\s/.test(c);
      switch (state) {
        case "text":
          state = c === "<" ? "open" : "text";
          break;
        case "open":
          if (c === "!") {
            bang = "";
            state = "bang";
          } else if (c === "/") {
            state = "close";
          } else if (/[A-Za-z]/.test(c)) {
            tag = c;
            state = "tag";
          } else {
            state = c === "<" ? "open" : "text";
          }
          break;
        case "bang":
          bang += c;
          if (bang.startsWith("--") ? bang.length >= 4 && bang.endsWith("-->") : c === ">") {
            state = "text";
          }
          break;
        case "close":
          state = c === ">" ? "text" : "close";
          break;
        case "tag":
          if (space || c === "/" || c === ">") {
            endTag();
            state = c === ">" ? "text" : "in";
          } else if (tag !== null) {
            tag += c;
          }
          break;
        case "in":
          if (c === ">") {
            state = "text";
          } else if (!space && c !== "/") {
            name = c;
            state = "name";
          }
          break;
        case "name":
        case "after":
          if (c === "=") {
            state = "before";
          } else if (c === ">" || c === "/") {
            endAttribute();
            state = c === ">" ? "text" : "in";
          } else if (space) {
            state = "after";
          } else if (state === "after") {
            endAttribute();
            name = c;
            state = "name";
          } else if (name !== null) {
            name += c;
          }
          break;
        case "before":
          if (c === '"' || c === "'") {
            quote = c;
            state = "quoted";
          } else if (c === ">") {
            endAttribute();
            state = "text";
          } else if (!space) {
            push(c);
            state = "unquoted";
          }
          break;
        case "quoted":
          if (c === quote) {
            endAttribute();
            state = "in";
          } else {
            push(c);
          }
          break;
        case "unquoted":
          if (space || c === ">") {
            endAttribute();
            state = c === ">" ? "text" : "in";
          } else {
            push(c);
          }
          break;
      }
    }
  }
  return out;
}

/** The static reading of values in one file: each name a value can take
 *  that the source spells, through conditionals, logical operators and
 *  same-module `const` bindings. A value it cannot resolve yields no name,
 *  leaving it to the rendered check. */
function analysis(/** @type {SourceCode} */ source) {
  /** @type {WeakMap<Scope.Scope, Map<unknown, Scope.Reference>>} */
  const indexed = new WeakMap();
  /** A scope's reference for an identifier, from an index built once per scope. */
  const reference = (/** @type {Scope.Scope} */ s, /** @type {Node} */ id) => {
    let index = indexed.get(s);
    if (index === undefined) {
      index = new Map(s.references.map((r) => [r.identifier, r]));
      indexed.set(s, index);
    }
    return index.get(id);
  };
  /** The variable a name resolves to: through its reference, which skips
   *  type-only declarations, else by name for a name with no reference.
   *  @returns {Scope.Variable | undefined} */
  const variable = (/** @type {Node & { type: "Identifier" }} */ id) => {
    for (let s = /** @type {Scope.Scope | null} */ (source.getScope(id)); s !== null; s = s.upper) {
      const r = reference(s, id);
      if (r !== undefined) {
        return r.resolved ?? undefined;
      }
    }
    for (let s = /** @type {Scope.Scope | null} */ (source.getScope(id)); s !== null; s = s.upper) {
      const v = s.set.get(id.name);
      if (v !== undefined) {
        return v;
      }
    }
    return undefined;
  };
  /** The initializer of the `const` an identifier names. */
  const constant = (/** @type {Node} */ node) => {
    const n = unwrap(node);
    const def = n.type === "Identifier" ? variable(n)?.defs : undefined;
    const d = def?.length === 1 ? def[0] : undefined;
    return d?.type === "Variable" &&
      d.parent.kind === "const" &&
      d.node.id.type === "Identifier" &&
      d.node.init !== null &&
      d.node.init !== undefined
      ? /** @type {Node} */ (d.node.init)
      : undefined;
  };
  /** Whether an identifier names the global, no declaration shadowing it. */
  const isGlobal = (/** @type {Node} */ node, /** @type {readonly string[]} */ names) => {
    const n = unwrap(node);
    return (
      n.type === "Identifier" &&
      names.includes(n.name) &&
      // typescript-eslint adds "Type" definitions, which ESLint's types omit.
      !(variable(n)?.defs ?? []).some((d) => /** @type {string} */ (d.type) !== "Type")
    );
  };

  /** @returns {Name[]} */
  const pieces = (
    /** @type {Parts} */ parts,
    /** @type {Mode} */ mode,
    /** @type {Node} */ node,
    /** @type {Set<Node>} */ seen,
  ) => {
    if (mode === "whole") {
      const kept = parts.filter((p) => p !== "");
      const only = kept.length === 1 ? kept[0] : undefined;
      if (parts.every((p) => typeof p === "string")) {
        return [{ node, name: parts.join("") }];
      }
      return only !== undefined && typeof only !== "string" ? values(only, mode, seen) : [];
    }
    /** @type {Name[]} */
    const out = [];
    /** @type {Parts} */
    let token = [];
    // A token is read when it is all static text or one whole expression;
    // one that mixes the two cannot be spelled out.
    const flush = () => {
      const [first] = token;
      if (token.length === 1 && first !== undefined && typeof first !== "string") {
        out.push(...values(first, mode, seen));
      } else if (token.length > 0 && token.every((t) => typeof t === "string")) {
        out.push({ node, name: token.join("") });
      }
      token = [];
    };
    for (const p of parts) {
      if (typeof p !== "string") {
        token.push(p);
        continue;
      }
      for (const c of p) {
        if (/\s/.test(c)) {
          flush();
        } else {
          token.push(c);
        }
      }
    }
    flush();
    return out;
  };

  /** @returns {Name[]} */
  const values = (
    /** @type {Node} */ node,
    /** @type {Mode} */ mode,
    /** @type {Set<Node>} */ seen = new Set(),
  ) => {
    const n = unwrap(node);
    if (seen.has(n)) {
      return [];
    }
    seen.add(n);
    switch (n.type) {
      case "Literal":
        return typeof n.value === "string" ? pieces([n.value], mode, n, seen) : [];
      case "TemplateLiteral":
        return pieces(templateParts(n), mode, n, seen);
      case "ConditionalExpression":
        return [
          ...values(/** @type {Node} */ (n.consequent), mode, seen),
          ...values(/** @type {Node} */ (n.alternate), mode, seen),
        ];
      case "LogicalExpression":
        return [
          ...values(/** @type {Node} */ (n.left), mode, seen),
          ...values(/** @type {Node} */ (n.right), mode, seen),
        ];
      case "Identifier": {
        const init = constant(n);
        return init === undefined ? [] : values(init, mode, seen);
      }
      default:
        return [];
    }
  };

  /** Each static markup text an expression can be. @returns {{ node: Node, parts: Parts }[]} */
  const markup = (/** @type {Node} */ node, /** @type {Set<Node>} */ seen = new Set()) => {
    const n = unwrap(node);
    if (seen.has(n)) {
      return [];
    }
    seen.add(n);
    switch (n.type) {
      case "Literal":
        return typeof n.value === "string" ? [{ node: n, parts: [n.value] }] : [];
      case "TemplateLiteral":
        return [{ node: n, parts: templateParts(n) }];
      case "ConditionalExpression":
        return [
          ...markup(/** @type {Node} */ (n.consequent), seen),
          ...markup(/** @type {Node} */ (n.alternate), seen),
        ];
      case "LogicalExpression":
        return [
          ...markup(/** @type {Node} */ (n.left), seen),
          ...markup(/** @type {Node} */ (n.right), seen),
        ];
      case "Identifier": {
        const init = constant(n);
        return init === undefined ? [] : markup(init, seen);
      }
      default:
        return [];
    }
  };

  /** The import a name binds, as its module and the name it imports. */
  const imported = (/** @type {Node} */ id) => {
    const d = id.type === "Identifier" ? variable(id)?.defs[0] : undefined;
    if (d?.type !== "ImportBinding") {
      return undefined;
    }
    // typescript-eslint also binds `import x = require()` as an ImportBinding,
    // which ESLint's types omit.
    /** @type {string} */
    const holder = d.parent.type;
    if (holder !== "ImportDeclaration") {
      return undefined;
    }
    const from = String(/** @type {{ source: { value: unknown } }} */ (d.parent).source.value);
    const spec = d.node;
    if (spec.type === "ImportNamespaceSpecifier") {
      return { from, name: "*" };
    }
    if (spec.type === "ImportSpecifier") {
      const i = spec.imported;
      return { from, name: i.type === "Identifier" ? i.name : String(i.value) };
    }
    return { from, name: "default" };
  };

  /** Whether a callee is the export `name` of `module`: its import under any
   *  local name, a namespace member, or a `const` bound to either.
   *  @returns {boolean} */
  const importedAs = (
    /** @type {Node} */ node,
    /** @type {string} */ module,
    /** @type {string} */ name,
    /** @type {Set<Node>} */ seen = new Set(),
  ) => {
    const n = unwrap(node);
    if (seen.has(n)) {
      return false;
    }
    seen.add(n);
    if (n.type === "Identifier") {
      const i = imported(n);
      if (i !== undefined) {
        return i.from === module && i.name === name;
      }
      const init = constant(n);
      return init !== undefined && importedAs(init, module, name, seen);
    }
    if (n.type === "MemberExpression") {
      const i = imported(unwrap(/** @type {Node} */ (n.object)));
      return i?.name === "*" && i.from === module && memberName(n) === name;
    }
    return false;
  };

  /** Whether a callee is an element factory, imported or bound to a `const`. */
  const isFactory = (/** @type {Node} */ node) =>
    [...FACTORIES].some(([module, name]) => importedAs(node, module, name));

  return {
    values,
    markup,
    isFactory,
    isGlobal,
    constant,
    pieces: (/** @type {Parts} */ parts, /** @type {Mode} */ mode, /** @type {Node} */ node) =>
      pieces(parts, mode, node, new Set()),
  };
}

/** @typedef {ReturnType<typeof analysis>} Analysis */

/**
 * A visitor calling `element` at each site creating an element and
 * `attribute` at each site setting one of its attributes.
 * @param {Analysis} a
 * @param {{ element?: (site: ElementSite) => void, attribute?: (site: AttributeSite) => void }} on
 * @returns {Rule.RuleListener}
 */
function sites(a, on) {
  const element = on.element ?? (() => undefined);
  const attribute = on.attribute ?? (() => undefined);
  const tagNames = (/** @type {Name[]} */ names) => names.map((t) => t.name);
  /** The site of one value node. */
  const valued = (
    /** @type {Node} */ node,
    /** @type {string} */ name,
    /** @type {string[]} */ tags,
    /** @type {Node | null | undefined} */ value,
  ) => {
    const v = value === null || value === undefined ? undefined : unwrap(value);
    const empty =
      v !== undefined &&
      ((v.type === "Literal" && v.value === null) ||
        (v.type === "Identifier" && v.name === "undefined"));
    attribute({
      node,
      name,
      tags,
      present: !empty,
      read: (mode) => (v === undefined ? [] : a.values(v, mode)),
    });
  };
  const html = (/** @type {{ node: Node, parts: Parts }[]} */ texts) => {
    for (const m of texts) {
      for (const e of readMarkup(m.parts)) {
        if (!("name" in e)) {
          element({ node: m.node, names: [{ node: m.node, name: e.tag }], html: true });
          continue;
        }
        const parts = e.value;
        attribute({
          node: m.node,
          name: e.name,
          tags: e.tag === null ? [] : [e.tag],
          present: true,
          read: (mode) => a.pieces(parts, mode, m.node),
        });
      }
    }
  };
  return {
    CallExpression(node) {
      const m = method(node);
      const args = /** @type {Node[]} */ (node.arguments);
      const at = m?.name === "createElement" ? 0 : m?.name === "createElementNS" ? 1 : -1;
      const tag =
        at >= 0 ? args[at] : a.isFactory(/** @type {Node} */ (node.callee)) ? args[0] : undefined;
      if (tag !== undefined) {
        const names = a.values(tag, "whole").map((t) => ({ ...t, name: t.name.toLowerCase() }));
        // Only an HTML element is custom: SVG names such as font-face carry a hyphen.
        const html = at !== 1 || staticText(args[0]) === "http://www.w3.org/1999/xhtml";
        element({ node, names, html });
        const props = at < 0 && args[1] !== undefined ? unwrap(args[1]) : undefined;
        for (const p of props?.type === "ObjectExpression" ? props.properties : []) {
          const key = keyName(/** @type {Node} */ (p));
          if (key !== undefined && p.type === "Property" && p.kind === "init") {
            valued(
              /** @type {Node} */ (p),
              attributeName(key),
              tagNames(names),
              /** @type {Node} */ (p.value),
            );
          }
        }
      }
      const set = m?.name === "setAttribute" ? 0 : m?.name === "setAttributeNS" ? 1 : -1;
      const name = set < 0 ? undefined : staticText(args[set]);
      if (name !== undefined && args[set + 1] !== undefined) {
        valued(node, name.toLowerCase(), [], args[set + 1]);
      }
      if (m?.name === "insertAdjacentHTML" && args[1] !== undefined) {
        html(a.markup(args[1]));
      }
    },
    AssignmentExpression(node) {
      const name = memberName(/** @type {Node} */ (node.left));
      if (name === "innerHTML" || name === "outerHTML") {
        html(a.markup(/** @type {Node} */ (node.right)));
      }
    },
    TaggedTemplateExpression(node) {
      const tag = unwrap(/** @type {Node} */ (node.tag));
      if ((tag.type === "Identifier" && tag.name === "html") || memberName(tag) === "html") {
        html([
          {
            node,
            parts: templateParts(/** @type {Node & { type: "TemplateLiteral" }} */ (node.quasi)),
          },
        ]);
      }
    },
    /** @param {Node} n */
    JSXOpeningElement(n) {
      const node = /** @type {JSXOpening} */ (/** @type {unknown} */ (n));
      if (node.name.type !== "JSXIdentifier" || !/^[a-z]|-/.test(node.name.name)) {
        return;
      }
      const tag = node.name.name;
      element({ node: n, names: [{ node: n, name: tag }], html: true });
      for (const attr of node.attributes) {
        if (attr.type !== "JSXAttribute" || attr.name.type !== "JSXIdentifier") {
          continue;
        }
        const v = attr.value;
        const value = v?.type === "JSXExpressionContainer" ? v.expression : v;
        valued(
          /** @type {Node} */ (/** @type {unknown} */ (attr)),
          attributeName(attr.name.name),
          [tag],
          value === null || value.type === "JSXEmptyExpression" ? undefined : value,
        );
      }
    },
  };
}

/** Merges visitors so each handler of a node type runs. @returns {Rule.RuleListener} */
function merge(/** @type {Rule.RuleListener[]} */ ...visitors) {
  /** @type {Record<string, ((node: Node) => void)[]>} */
  const by = {};
  for (const v of visitors) {
    for (const [type, fn] of Object.entries(v)) {
      (by[type] ??= []).push(/** @type {(node: Node) => void} */ (fn));
    }
  }
  return Object.fromEntries(
    Object.entries(by).map(([type, fns]) => [
      type,
      (/** @type {Node} */ node) => {
        for (const fn of fns) {
          fn(node);
        }
      },
    ]),
  );
}

/** A node's code on one line, for a message. */
const code = (/** @type {SourceCode} */ source, /** @type {Node} */ node) =>
  source.getText(node).replace(/\s+/g, " ").slice(0, 80);

/** How many leading arguments of each classList method are classes. */
const CLASS_LIST_ARGUMENTS = new Map([
  ["add", Infinity],
  ["remove", Infinity],
  ["replace", 2],
  ["toggle", 1],
]);

/** @type {Rule.RuleModule} */
const knownClass = {
  meta: {
    type: "problem",
    docs: { description: "A class the app writes is one of the design language's" },
    schema: [],
    messages: { unknown: 'class "{{name}}" is not in the stylesheet' },
  },
  create(context) {
    const a = analysis(context.sourceCode);
    const check = (/** @type {Name[]} */ names, /** @type {string[]} */ tags) => {
      for (const { node, name } of names) {
        const code = tags.length > 0 && tags.every((t) => isCodeLanguage(t, name));
        if (!SYSTEM_CLASSES.has(name) && !code) {
          context.report({ node, messageId: "unknown", data: { name } });
        }
      }
    };
    return merge(
      sites(a, {
        attribute(s) {
          if (s.name === "class") {
            check(s.read("class"), s.tags);
          }
        },
      }),
      {
        AssignmentExpression(node) {
          if (memberName(/** @type {Node} */ (node.left)) === "className") {
            check(a.values(/** @type {Node} */ (node.right), "class"), []);
          }
        },
        CallExpression(node) {
          const m = method(node);
          if (m !== undefined && memberName(m.receiver) === "classList") {
            for (const arg of node.arguments.slice(0, CLASS_LIST_ARGUMENTS.get(m.name) ?? 0)) {
              check(a.values(/** @type {Node} */ (arg), "class"), []);
            }
          }
        },
      },
    );
  },
};

/** @type {Rule.RuleModule} */
const knownIcon = {
  meta: {
    type: "problem",
    docs: { description: "A glyph the app names is one of ui's icons" },
    schema: [],
    messages: { unknown: 'glyph "{{name}}" is not one of ui\'s icons' },
  },
  create(context) {
    const a = analysis(context.sourceCode);
    const check = (/** @type {Name[]} */ names) => {
      for (const { node, name } of names) {
        if (!ICONS.has(name)) {
          context.report({ node, messageId: "unknown", data: { name } });
        }
      }
    };
    return merge(
      sites(a, {
        attribute(s) {
          if (s.name === "data-cp-icon") {
            check(s.read("whole"));
          }
        },
      }),
      {
        AssignmentExpression(node) {
          const left = unwrap(/** @type {Node} */ (node.left));
          if (
            left.type === "MemberExpression" &&
            memberName(left) === "cpIcon" &&
            memberName(/** @type {Node} */ (left.object)) === "dataset"
          ) {
            check(a.values(/** @type {Node} */ (node.right), "whole"));
          }
        },
      },
    );
  },
};

const isStyle = (/** @type {Node | null | undefined} */ node) => memberName(node) === "style";

/** Whether an assignment or update target, or a leaf of its destructuring
 *  pattern, is `x.style` or one of its members.
 *  @returns {boolean} */
function stylesTarget(/** @type {Node} */ node) {
  if (node.type === "ObjectPattern") {
    return node.properties.some((p) =>
      stylesTarget(/** @type {Node} */ (p.type === "Property" ? p.value : p)),
    );
  }
  if (node.type === "ArrayPattern") {
    return node.elements.some((e) => e !== null && stylesTarget(/** @type {Node} */ (e)));
  }
  if (node.type === "RestElement") {
    return stylesTarget(/** @type {Node} */ (node.argument));
  }
  if (node.type === "AssignmentPattern") {
    return stylesTarget(/** @type {Node} */ (node.left));
  }
  const n = unwrap(node);
  return isStyle(n) || (n.type === "MemberExpression" && isStyle(/** @type {Node} */ (n.object)));
}

/** Whether `setProperty` or `removeProperty` names a custom property ui
 *  leaves for an app to set. */
function documented(/** @type {Node | undefined} */ name) {
  const text = staticText(name);
  return text !== undefined && STYLE_PROPERTIES.get(text) === "app";
}

/** @type {Rule.RuleModule} */
const noInlineStyle = {
  meta: {
    type: "problem",
    docs: { description: "The app writes no inline style" },
    schema: [],
    messages: { inline: "an inline style write: {{code}}" },
  },
  create(context) {
    const source = context.sourceCode;
    const report = (/** @type {Node} */ node) => {
      context.report({ node, messageId: "inline", data: { code: code(source, node) } });
    };
    const loopTarget = (/** @type {Node} */ left) => {
      if (left.type !== "VariableDeclaration" && stylesTarget(left)) {
        report(left);
      }
    };
    return merge(
      sites(analysis(source), {
        attribute(s) {
          if (s.name === "style" && s.present) {
            report(s.node);
          }
        },
      }),
      {
        AssignmentExpression(node) {
          if (stylesTarget(/** @type {Node} */ (node.left))) {
            report(node);
          }
        },
        UpdateExpression(node) {
          if (stylesTarget(/** @type {Node} */ (node.argument))) {
            report(node);
          }
        },
        ForInStatement(node) {
          loopTarget(/** @type {Node} */ (node.left));
        },
        ForOfStatement(node) {
          loopTarget(/** @type {Node} */ (node.left));
        },
        CallExpression(node) {
          const m = method(node);
          const first = /** @type {Node | undefined} */ (node.arguments[0]);
          if (
            (m !== undefined &&
              isStyle(m.receiver) &&
              (m.name === "setProperty" || m.name === "removeProperty") &&
              !documented(first)) ||
            (m?.name === "assign" &&
              m.receiver.type === "Identifier" &&
              m.receiver.name === "Object" &&
              first !== undefined &&
              isStyle(first)) ||
            (m !== undefined &&
              memberName(m.receiver) === "attributeStyleMap" &&
              ["set", "append", "delete", "clear"].includes(m.name))
          ) {
            report(node);
          }
        },
      },
    );
  },
};

/** The `importKind` or `exportKind` the TypeScript parser adds, `"type"` for a type-only form. */
const kind = (/** @type {object} */ node, /** @type {string} */ key) =>
  /** @type {Record<string, unknown>} */ (node)[key];

/** A module specifier's path, its query (`?url`) and hash cut off, naming a stylesheet. */
const SHEET_FILE = /\.(?:css|scss|sass|less|styl|pcss)$/i;

/** An import source's values as Parts, one per conditional arm.
 *  @returns {Parts[]} */
function sourceForms(/** @type {Node} */ node) {
  if (node.type === "ConditionalExpression") {
    return [
      ...sourceForms(/** @type {Node} */ (node.consequent)),
      ...sourceForms(/** @type {Node} */ (node.alternate)),
    ];
  }
  const parts = sourceParts(node);
  return parts.length === 0 ? [] : [parts];
}

/** A source as Parts: a template's strings and substitutions, its one string, a `+` chain of these
 *  with any other operand as a substitution, or none for any other expression. */
function sourceParts(/** @type {Node} */ node) {
  if (node.type === "TemplateLiteral") {
    return templateParts(node);
  }
  if (node.type === "BinaryExpression" && node.operator === "+") {
    /** @type {Parts} */
    const parts = [];
    for (const side of [node.left, node.right]) {
      const p = sourceParts(/** @type {Node} */ (side));
      parts.push(...(p.length === 0 ? [/** @type {Node} */ (side)] : p));
    }
    return parts.some((p) => typeof p === "string") ? parts : [];
  }
  return node.type === "Literal" && typeof node.value === "string" ? [node.value] : [];
}

/** The `styles` option's entries. */
function sheetEntries(/** @type {unknown[]} */ [options]) {
  const styles =
    typeof options === "object" && options !== null && "styles" in options ? options.styles : [];
  return new Set(Array.isArray(styles) ? styles.map(String) : []);
}

/** @type {Rule.RuleModule} */
const noOwnSheet = {
  meta: {
    type: "problem",
    docs: { description: "The app builds, adopts or imports no stylesheet of its own" },
    schema: [
      {
        type: "object",
        properties: { styles: { type: "array", items: { type: "string" } } },
        additionalProperties: false,
      },
    ],
    messages: {
      rule: "a rule written into a sheet",
      construct: "a sheet the app constructs",
      adopt: "a sheet the app adopts",
      element: "a <style> element",
      import: "a stylesheet the app imports: {{source}}",
    },
  },
  create(context) {
    const entries = sheetEntries(context.options);
    const imports = (/** @type {Node} */ node, /** @type {Node} */ specifier) => {
      for (const parts of sourceForms(specifier)) {
        const head = parts[0];
        const source = parts.map((p) => (typeof p === "string" ? p : "${…}")).join("");
        const spelled = parts
          .map((p) => (typeof p === "string" ? p : `\${${context.sourceCode.getText(p)}}`))
          .join("");
        if (
          SHEET_FILE.test(source.replace(/[?#].*/s, "")) &&
          !(typeof head === "string" && head.startsWith("@cplieger/ui/")) &&
          !entries.has(spelled)
        ) {
          context.report({ node, messageId: "import", data: { source } });
        }
      }
    };
    const adopted = (/** @type {Node} */ node) => {
      const n = unwrap(node);
      return (
        memberName(n) === "adoptedStyleSheets" ||
        (n.type === "MemberExpression" &&
          memberName(/** @type {Node} */ (n.object)) === "adoptedStyleSheets")
      );
    };
    return merge(
      sites(analysis(context.sourceCode), {
        element(s) {
          if (s.names.some((t) => t.name === "style")) {
            context.report({ node: s.node, messageId: "element" });
          }
        },
      }),
      {
        NewExpression(node) {
          const callee = unwrap(/** @type {Node} */ (node.callee));
          const name = callee.type === "Identifier" ? callee.name : memberName(callee);
          if (name === "CSSStyleSheet") {
            context.report({ node, messageId: "construct" });
          }
        },
        AssignmentExpression(node) {
          if (adopted(/** @type {Node} */ (node.left))) {
            context.report({ node, messageId: "adopt" });
          }
        },
        CallExpression(node) {
          const m = method(node);
          if (m?.name === "insertRule" || m?.name === "replaceSync") {
            context.report({ node, messageId: "rule" });
          }
          if (
            m !== undefined &&
            adopted(m.receiver) &&
            ["push", "unshift", "splice"].includes(m.name)
          ) {
            context.report({ node, messageId: "adopt" });
          }
        },
        ImportDeclaration(node) {
          if (kind(node, "importKind") !== "type") {
            imports(node, /** @type {Node} */ (node.source));
          }
        },
        ExportNamedDeclaration(node) {
          if (
            node.source !== null &&
            node.source !== undefined &&
            kind(node, "exportKind") !== "type"
          ) {
            imports(node, /** @type {Node} */ (node.source));
          }
        },
        ExportAllDeclaration(node) {
          if (kind(node, "exportKind") !== "type") {
            imports(node, /** @type {Node} */ (node.source));
          }
        },
        ImportExpression(node) {
          imports(node, /** @type {Node} */ (node.source));
        },
      },
    );
  },
};

/** @type {Rule.RuleModule} */
const noCustomElement = {
  meta: {
    type: "problem",
    docs: { description: "The app defines and draws no custom element" },
    schema: [],
    messages: {
      define: "defines a custom element",
      tag: "<{{name}}> is not a ui element",
    },
  },
  create(context) {
    const a = analysis(context.sourceCode);
    /** Whether a receiver is the custom element registry, or a `const` bound to it.
     *  @returns {boolean} */
    const registry = (/** @type {Node} */ node, /** @type {Set<Node>} */ seen = new Set()) => {
      const n = unwrap(node);
      if (seen.has(n)) {
        return false;
      }
      seen.add(n);
      const init = a.constant(n);
      return (
        a.isGlobal(n, ["customElements"]) ||
        memberName(n) === "customElements" ||
        (init !== undefined && registry(init, seen))
      );
    };
    return merge(
      sites(a, {
        // A custom element's name holds a hyphen:
        // https://html.spec.whatwg.org/multipage/custom-elements.html#valid-custom-element-name
        element(s) {
          for (const { name } of s.names) {
            if (s.html && name.includes("-") && !ELEMENTS.has(name)) {
              context.report({ node: s.node, messageId: "tag", data: { name } });
            }
          }
        },
      }),
      {
        CallExpression(node) {
          const m = method(node);
          if (m?.name === "define" && registry(m.receiver)) {
            context.report({ node, messageId: "define" });
          }
        },
      },
    );
  },
};

const ASK_DOCS = "https://github.com/cplieger/ui/blob/dev/docs/feedback/notifications.md";

/** The subpath only the two apps exempt from asking on a press may import. */
const NEXT_CLICK = "@cplieger/ui/notifications-next-click";

/** Whether a module specifier names the deferred ask, a query or hash a
 *  bundler resolves past included. */
const nextClick = (/** @type {Node | null | undefined} */ source) =>
  source !== null &&
  source !== undefined &&
  staticText(unwrap(source))?.replace(/[?#].*/s, "") === NEXT_CLICK;

/** @type {Rule.RuleModule} */
const askOnPress = {
  meta: {
    type: "problem",
    docs: {
      description: "The app references no deferred notification ask",
      url: ASK_DOCS,
    },
    schema: [],
    messages: {
      deferred: `Ask for the notification permission only from a press, on the control that turns this device's browser notifications on or on an offer beside work the person waits on: call \`askNotifications(event)\` from \`@cplieger/ui/notifications\` first in that click handler. \`${NEXT_CLICK}\` asks on a later click, which only the two exempt apps may do. A type alone comes in through \`import type\`, or \`export type\` for a re-export. See ${ASK_DOCS}`,
    },
  },
  create(context) {
    const a = analysis(context.sourceCode);
    const imports = (/** @type {Node} */ node, /** @type {Node | null | undefined} */ source) => {
      if (nextClick(source)) {
        context.report({ node, messageId: "deferred" });
      }
    };
    return {
      ImportDeclaration(node) {
        if (kind(node, "importKind") !== "type") {
          imports(node, /** @type {Node} */ (node.source));
        }
      },
      ExportNamedDeclaration(node) {
        if (kind(node, "exportKind") !== "type") {
          imports(node, /** @type {Node | null | undefined} */ (node.source));
        }
      },
      ExportAllDeclaration(node) {
        if (kind(node, "exportKind") !== "type") {
          imports(node, /** @type {Node} */ (node.source));
        }
      },
      ImportExpression(node) {
        imports(node, /** @type {Node} */ (node.source));
      },
      CallExpression(node) {
        if (a.isGlobal(/** @type {Node} */ (node.callee), ["require"])) {
          imports(node, /** @type {Node | undefined} */ (node.arguments[0]));
        }
      },
      TSImportEqualsDeclaration(/** @type {Node} */ node) {
        const ref = /** @type {{ moduleReference?: { type: string; expression?: Node } }} */ (node)
          .moduleReference;
        if (kind(node, "importKind") !== "type" && ref?.type === "TSExternalModuleReference") {
          imports(node, ref.expression);
        }
      },
    };
  },
};

const rules = {
  "known-class": knownClass,
  "known-icon": knownIcon,
  "no-inline-style": noInlineStyle,
  "no-own-sheet": noOwnSheet,
  "no-custom-element": noCustomElement,
  "ask-on-press": askOnPress,
};

/** @type {Linter.Config} */
const recommended = {
  name: "@cplieger/ui/recommended",
  rules: Object.fromEntries(Object.keys(rules).map((r) => [`@cplieger/ui/${r}`, "error"])),
};

/** The plugin; `configs.recommended` turns every rule on as an error. */
const plugin = {
  meta: { name: "@cplieger/ui" },
  /** @type {Record<string, Rule.RuleModule>} */
  rules,
  configs: { recommended },
};
recommended.plugins = { "@cplieger/ui": /** @type {ESLint.Plugin} */ (plugin) };

export default plugin;
