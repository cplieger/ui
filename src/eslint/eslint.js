/**
 * An ESLint plugin that reports an app's source drawing outside the design
 * language. JavaScript, since Node loads no TypeScript from node_modules.
 * @module
 */

/** @import { ESLint, Linter, Rule, Scope, SourceCode } from "eslint" */

import { ICONS, STYLE_PROPERTIES, SYSTEM_CLASSES } from "./lists.gen.js";

/** @typedef {Rule.Node} Node */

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
  if (node?.type !== "MemberExpression") {
    return undefined;
  }
  if (node.computed) {
    return staticText(/** @type {Node} */ (node.property));
  }
  return node.property.type === "Identifier" ? node.property.name : undefined;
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
  const callee = /** @type {Node} */ (node.callee);
  const name = memberName(callee);
  return callee.type === "MemberExpression" && name !== undefined
    ? { name, receiver: /** @type {Node} */ (callee.object) }
    : undefined;
}

/** The value argument and lower-cased name of `setAttribute(name, value)`
 *  or `setAttributeNS(ns, name, value)`; HTML lower-cases the name:
 *  https://dom.spec.whatwg.org/#dom-element-setattribute */
function attributeWrite(/** @type {Node & { type: "CallExpression" }} */ node) {
  const m = method(node);
  const at = m?.name === "setAttribute" ? 0 : m?.name === "setAttributeNS" ? 1 : -1;
  const name = at < 0 ? undefined : staticText(/** @type {Node} */ (node.arguments[at]));
  const value = node.arguments[at + 1];
  return name === undefined || value === undefined
    ? undefined
    : { name: name.toLowerCase(), value: /** @type {Node} */ (value) };
}

/** Each value an expression can take that the check reads: both arms of a
 *  conditional, else the expression itself. */
function arms(/** @type {Node} */ node) {
  /** @type {Node[]} */
  const out = [];
  const walk = (/** @type {Node} */ n) => {
    if (n.type === "ConditionalExpression") {
      walk(/** @type {Node} */ (n.consequent));
      walk(/** @type {Node} */ (n.alternate));
    } else {
      out.push(n);
    }
  };
  walk(node);
  return out;
}

/** Stands for a template's expression `i` in its text. It holds no
 *  whitespace, quote or HTML delimiter, so a token or attribute value that
 *  touches the expression keeps it, and a nested template stays out of the
 *  outer one's text. */
const hole = (/** @type {number} */ i) => `\uE000${i}\uE001`;
const HOLE = /\uE000(\d+)\uE001/g;
/** Static text may hold U+E000 (icon fonts map glyphs there); it is replaced
 *  so that text never spells a hole, which would read the literal as its own
 *  expression and recurse without end. */
const unhole = (/** @type {string} */ text) => text.replaceAll("\uE000", "\uFFFD");

/** A literal's text with each `${…}` as its hole, or undefined for any other
 *  expression. */
function literalText(/** @type {Node} */ node) {
  if (node.type === "Literal") {
    return typeof node.value === "string" ? unhole(node.value) : undefined;
  }
  if (node.type !== "TemplateLiteral") {
    return undefined;
  }
  return node.quasis
    .map((q, i) => unhole(q.value.cooked ?? "") + (i < node.expressions.length ? hole(i) : ""))
    .join("");
}

/** A node's code on one line, for a message. */
const code = (/** @type {SourceCode} */ source, /** @type {Node} */ node) =>
  source.getText(node).replace(/\s+/g, " ").slice(0, 80);

/** The value of each `name=` attribute in an HTML fragment, quoted or not;
 *  HTML attribute names match in any case. */
function htmlAttributes(/** @type {string} */ text, /** @type {string} */ name) {
  if (!text.includes("<")) {
    return [];
  }
  const re = new RegExp(`\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s"'=<>\`]+))`, "gi");
  return [...text.matchAll(re)].map((m) => m[1] ?? m[2] ?? m[3] ?? "");
}

/** Reports each token of a class list or glyph the list lacks, and each the
 *  check cannot read. */
function reader(
  /** @type {Rule.RuleContext} */ context,
  /** @type {ReadonlySet<string>} */ known,
  /** @type {(text: string) => string[]} */ split,
) {
  const source = context.sourceCode;
  const computed = (/** @type {Node} */ node) => {
    context.report({ node, messageId: "computed", data: { code: code(source, node) } });
  };
  /** An expression standing as a whole token is read as a value; one that
   *  touches static text makes the token computed. */
  const tokens = (/** @type {Node} */ node, /** @type {string} */ text) => {
    const expressions = node.type === "TemplateLiteral" ? node.expressions : [];
    const at = (/** @type {RegExpMatchArray} */ h) =>
      /** @type {Node} */ (expressions[Number(h[1])]);
    for (const t of split(text)) {
      const holes = [...t.matchAll(HOLE)];
      if (holes.length === 0) {
        if (!known.has(t)) {
          context.report({ node, messageId: "unknown", data: { name: t } });
        }
      } else if (holes.length === 1 && holes[0]?.[0] === t) {
        value(at(holes[0]));
      } else {
        for (const h of holes) {
          computed(at(h));
        }
      }
    }
  };
  const value = (/** @type {Node} */ node) => {
    for (const arm of arms(node)) {
      const text = literalText(arm);
      if (text === undefined) {
        computed(arm);
      } else {
        tokens(arm, text);
      }
    }
  };
  return {
    value,
    html(/** @type {Node} */ node, /** @type {string} */ attribute) {
      for (const v of htmlAttributes(literalText(node) ?? "", attribute)) {
        tokens(node, v);
      }
    },
  };
}

/** How many leading arguments of each classList method are classes. */
const CLASS_LIST_ARGUMENTS = new Map([
  ["add", Infinity],
  ["remove", Infinity],
  ["replace", 2],
  ["toggle", 1],
]);

const classList = (/** @type {string} */ text) => text.split(/\s+/).filter((t) => t !== "");
const glyph = (/** @type {string} */ text) => [text];

/** @type {Rule.RuleModule} */
const knownClass = {
  meta: {
    type: "problem",
    docs: { description: "A class the app writes is one of the design language's" },
    schema: [],
    messages: {
      unknown: 'class "{{name}}" is not in the stylesheet',
      computed: "a class the check cannot read: {{code}}",
    },
  },
  create(context) {
    const read = reader(context, SYSTEM_CLASSES, classList);
    return {
      AssignmentExpression(node) {
        if (memberName(/** @type {Node} */ (node.left)) === "className") {
          read.value(/** @type {Node} */ (node.right));
        }
      },
      Property(node) {
        const key = keyName(node);
        if (node.parent.type === "ObjectExpression" && (key === "className" || key === "class")) {
          read.value(/** @type {Node} */ (node.value));
        }
      },
      CallExpression(node) {
        const m = method(node);
        if (m !== undefined && memberName(m.receiver) === "classList") {
          for (const a of node.arguments.slice(0, CLASS_LIST_ARGUMENTS.get(m.name) ?? 0)) {
            read.value(/** @type {Node} */ (a));
          }
        }
        const attr = attributeWrite(node);
        if (attr?.name === "class") {
          read.value(attr.value);
        }
      },
      Literal(node) {
        read.html(node, "class");
      },
      TemplateLiteral(node) {
        read.html(node, "class");
      },
    };
  },
};

/** @type {Rule.RuleModule} */
const knownIcon = {
  meta: {
    type: "problem",
    docs: { description: "A glyph the app names is one of ui's icons" },
    schema: [],
    messages: {
      unknown: 'glyph "{{name}}" is not one of ui\'s icons',
      computed: "a glyph the check cannot read: {{code}}",
    },
  },
  create(context) {
    const read = reader(context, ICONS, glyph);
    return {
      AssignmentExpression(node) {
        const left = /** @type {Node} */ (node.left);
        if (
          left.type === "MemberExpression" &&
          memberName(left) === "cpIcon" &&
          memberName(/** @type {Node} */ (left.object)) === "dataset"
        ) {
          read.value(/** @type {Node} */ (node.right));
        }
      },
      Property(node) {
        if (node.parent.type === "ObjectExpression" && keyName(node) === "data-cp-icon") {
          read.value(/** @type {Node} */ (node.value));
        }
      },
      CallExpression(node) {
        const attr = attributeWrite(node);
        if (attr?.name === "data-cp-icon") {
          read.value(attr.value);
        }
      },
      Literal(node) {
        read.html(node, "data-cp-icon");
      },
      TemplateLiteral(node) {
        read.html(node, "data-cp-icon");
      },
    };
  },
};

/** The words `Intl`'s formats and ui's relative time take as a `style`
 *  option, which is no inline style. */
const FORMAT_STYLES = new Set([
  "long",
  "short",
  "narrow",
  "decimal",
  "percent",
  "unit",
  "currency",
]);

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
  return (
    isStyle(node) ||
    (node.type === "MemberExpression" && isStyle(/** @type {Node} */ (node.object)))
  );
}

/** Whether `setProperty` or `removeProperty` names a custom property ui
 *  documents for an app to set; a glyph's image comes from its data-cp-icon. */
function documented(/** @type {Node | undefined} */ name) {
  const text = staticText(name);
  return (
    text !== undefined &&
    text.startsWith("--") &&
    text !== "--cp-icon-image" &&
    STYLE_PROPERTIES.has(text)
  );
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
    return {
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
            isStyle(first)) ||
          (m !== undefined &&
            memberName(m.receiver) === "attributeStyleMap" &&
            ["set", "append", "delete", "clear"].includes(m.name)) ||
          attributeWrite(node)?.name === "style"
        ) {
          report(node);
        }
      },
      Property(node) {
        if (
          node.parent.type === "ObjectExpression" &&
          node.kind === "init" &&
          !node.method &&
          keyName(node) === "style" &&
          !FORMAT_STYLES.has(staticText(/** @type {Node} */ (node.value)) ?? "")
        ) {
          report(node);
        }
      },
      Literal(node) {
        if (htmlAttributes(staticText(node) ?? "", "style").length > 0) {
          report(node);
        }
      },
      TemplateLiteral(node) {
        if (htmlAttributes(literalText(node) ?? "", "style").length > 0) {
          report(node);
        }
      },
    };
  },
};

/** @type {Rule.RuleModule} */
const noOwnSheet = {
  meta: {
    type: "problem",
    docs: { description: "The app builds or adopts no stylesheet of its own" },
    schema: [],
    messages: {
      rule: "a rule inserted into a sheet",
      construct: "a sheet the app constructs",
      adopt: "a sheet the app adopts",
      element: "a <style> element",
    },
  },
  create(context) {
    const styleTag = (/** @type {Node} */ node, /** @type {string | undefined} */ text) => {
      if (text !== undefined && /<style[\s>/]/i.test(text)) {
        context.report({ node, messageId: "element" });
      }
    };
    return {
      NewExpression(node) {
        const callee = /** @type {Node} */ (node.callee);
        const name = callee.type === "Identifier" ? callee.name : memberName(callee);
        if (name === "CSSStyleSheet") {
          context.report({ node, messageId: "construct" });
        }
      },
      AssignmentExpression(node) {
        if (memberName(/** @type {Node} */ (node.left)) === "adoptedStyleSheets") {
          context.report({ node, messageId: "adopt" });
        }
      },
      CallExpression(node) {
        const m = method(node);
        if (m?.name === "insertRule") {
          context.report({ node, messageId: "rule" });
        }
        if (
          memberName(m?.receiver) === "adoptedStyleSheets" &&
          ["push", "unshift", "splice"].includes(m?.name ?? "")
        ) {
          context.report({ node, messageId: "adopt" });
        }
        const at = m?.name === "createElement" ? 0 : m?.name === "createElementNS" ? 1 : -1;
        const tag = at < 0 ? undefined : staticText(/** @type {Node} */ (node.arguments[at]));
        if (tag?.toLowerCase() === "style") {
          context.report({ node, messageId: "element" });
        }
      },
      Literal(node) {
        styleTag(node, staticText(node));
      },
      TemplateLiteral(node) {
        styleTag(node, literalText(node));
      },
    };
  },
};

/** @type {Rule.RuleModule} */
const noCustomElement = {
  meta: {
    type: "problem",
    docs: { description: "The app defines no custom element" },
    schema: [],
    messages: { define: "defines a custom element" },
  },
  create(context) {
    return {
      CallExpression(node) {
        const m = method(node);
        const registry =
          m?.receiver.type === "Identifier"
            ? m.receiver.name
            : memberName(/** @type {Node | undefined} */ (m?.receiver));
        if (m?.name === "define" && registry === "customElements") {
          context.report({ node, messageId: "define" });
        }
      },
    };
  },
};

/** The window members that reach another browsing context. */
const OTHER = new Set(["parent", "top", "opener", "frameElement", "open"]);
const WINDOWS = ["window", "self", "globalThis"];

/** Each reference to the global `name`, one no declaration in the file
 *  shadows; a configured global is a variable with no definition. */
function globalReferences(/** @type {Scope.Scope | null} */ global, /** @type {string} */ name) {
  if (global === null) {
    return [];
  }
  const declared = global.set.get(name);
  const own = declared?.defs.length === 0 ? declared.references : [];
  return [...own, ...global.through.filter((r) => r.identifier.name === name)];
}

/** @type {Rule.RuleModule} */
const noOtherWindow = {
  meta: {
    type: "problem",
    docs: { description: "The app reaches no other window" },
    schema: [],
    messages: { reach: "reaches another window: {{name}}" },
  },
  create(context) {
    const reach = (/** @type {Node} */ node, /** @type {string} */ name) => {
      context.report({ node, messageId: "reach", data: { name } });
    };
    /** A destructuring pattern's keys that reach another window. */
    const pattern = (/** @type {Node} */ p) => {
      if (p.type === "ObjectPattern") {
        for (const prop of p.properties) {
          const key = prop.type === "Property" ? keyName(/** @type {Node} */ (prop)) : undefined;
          if (key !== undefined && OTHER.has(key)) {
            reach(/** @type {Node} */ (prop), key);
          }
        }
      }
    };
    return {
      Program() {
        const global = context.sourceCode.scopeManager.globalScope;
        for (const name of OTHER) {
          for (const ref of globalReferences(global, name)) {
            reach(/** @type {Node} */ (ref.identifier), name);
          }
        }
        for (const ref of WINDOWS.flatMap((w) => globalReferences(global, w))) {
          const id = /** @type {Node} */ (ref.identifier);
          const parent = /** @type {Node | null} */ (id.parent);
          if (parent === null) {
            continue;
          }
          const name = parent.type === "MemberExpression" ? memberName(parent) : undefined;
          if (parent.type === "MemberExpression" && parent.object === id && name !== undefined) {
            if (OTHER.has(name)) {
              reach(/** @type {Node} */ (parent.property), name);
            }
          } else if (parent.type === "VariableDeclarator" && parent.init === id) {
            pattern(/** @type {Node} */ (parent.id));
          } else if (parent.type === "AssignmentExpression" && parent.right === id) {
            pattern(/** @type {Node} */ (parent.left));
          }
        }
      },
      MemberExpression(node) {
        const name = memberName(node);
        if (
          name !== undefined &&
          OTHER.has(name) &&
          memberName(/** @type {Node} */ (node.object)) === "defaultView"
        ) {
          reach(/** @type {Node} */ (node.property), name);
        }
      },
      // With three arguments Document.open opens a window; with fewer it
      // reopens this document: https://html.spec.whatwg.org/multipage/dynamic-markup-insertion.html#dom-document-open-window
      CallExpression(node) {
        const m = method(node);
        if (
          m?.name === "open" &&
          m.receiver.type === "Identifier" &&
          m.receiver.name === "document" &&
          (node.arguments.length >= 3 || node.arguments.some((a) => a.type === "SpreadElement"))
        ) {
          reach(node, "open");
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
  "no-other-window": noOtherWindow,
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
