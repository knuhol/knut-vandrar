/** Type-only wrappers do not change the runtime decision or literal. */
const TYPE_WRAPPERS = new Set([
  'TSAsExpression',
  'TSInstantiationExpression',
  'TSSatisfiesExpression',
  'TSTypeAssertion',
  'TSNonNullExpression',
])

export function unwrap(expression) {
  while (TYPE_WRAPPERS.has(expression.type)) {
    expression = expression.expression
  }

  return expression
}

function rendersMarkup(expression) {
  const value = unwrap(expression)

  return value.type === 'JSXElement' || value.type === 'JSXFragment'
}

const TEXT_ATTRIBUTES = new Set([
  'aria-label',
  'aria-description',
  'aria-valuetext',
  'alt',
  'placeholder',
  'title',
  'helperText',
])

function literalText(node) {
  if (node.type === 'JSXExpressionContainer') {
    node = unwrap(node.expression)
  }
  if (node.type === 'TemplateLiteral' && node.expressions.length === 0) {
    return node.quasis[0].value.cooked
  }
  if (node.type === 'Literal' || node.type === 'JSXText') {
    return node.value
  }
}

export const visibleCopy = {
  meta: {
    type: 'problem',
    schema: [],
    messages: { literal: 'Resolve user-facing text through the appropriate messages.' },
  },
  create(context) {
    function check(node) {
      const text = literalText(node)
      if (typeof text === 'string' && /\p{L}/u.test(text)) {
        context.report({ node, messageId: 'literal' })
      }
    }

    return {
      JSXText: check,
      'JSXElement > JSXExpressionContainer, JSXFragment > JSXExpressionContainer': check,
      JSXAttribute(node) {
        if (node.value && TEXT_ATTRIBUTES.has(node.name.name)) {
          check(node.value)
        }
      },
    }
  },
}

// ESLint's no-nested-ternary would also reject declarative rendering, but misses
// compound tests and assertions. Only inspect the direct choices in this decision.
export const proceduralChoices = {
  meta: {
    type: 'suggestion',
    schema: [],
    messages: { compound: 'Give the inner choice a name or use explicit control flow.' },
  },
  create(context) {
    return {
      ConditionalExpression(node) {
        const condition = unwrap(node.test)
        if (condition.type === 'ConditionalExpression') {
          context.report({ node: condition, messageId: 'compound' })
        }
        for (const branch of [node.consequent, node.alternate]) {
          const choice = unwrap(branch)
          if (choice.type !== 'ConditionalExpression') {
            continue
          }
          if (!rendersMarkup(choice.consequent) && !rendersMarkup(choice.alternate)) {
            context.report({ node: choice, messageId: 'compound' })
          }
        }
      },
    }
  },
}
