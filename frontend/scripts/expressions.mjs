/** Type-only wrappers do not change the runtime decision or literal. */
export function unwrap(expression) {
  while (
    ['TSAsExpression', 'TSSatisfiesExpression', 'TSTypeAssertion', 'TSNonNullExpression'].includes(
      expression.type,
    )
  ) {
    expression = expression.expression
  }

  return expression
}

function rendersMarkup(expression) {
  const value = unwrap(expression)

  return value.type === 'JSXElement' || value.type === 'JSXFragment'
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
