// Only animate the insects while the walker is visiting or leaving the fell.
// The moose finishes a nod even if the walker has moved on.
export function sceneMotion(fire: SVGGElement, swarm: SVGGElement, head: SVGGElement) {
  const insects = [...swarm.querySelectorAll('[data-insect]')].map((body) => ({
    body,
    wings: body.querySelector('[data-wing]'),
  }))
  let moving = false,
    atFell = false,
    atBog = false
  let frame = 0,
    last = 0,
    weight = 0
  let timer: number | undefined
  let nod: Animation | undefined
  function hover(now: number) {
    frame = 0
    const active = atFell && moving && Object.hasOwn(swarm.dataset, 'visible')
    const elapsed = last ? Math.min(75, now - last) : 0
    last = now
    weight = Math.max(0, Math.min(1, weight + elapsed / (active ? 320 : -420)))
    const amplitude = weight * weight * (3 - 2 * weight)
    const t = now / 1000
    for (const [index, insect] of insects.entries()) {
      const phase = t * [2.4, 1.9, 2.2][index] + index * 2.7
      const x = amplitude * (6.4 * Math.sin(phase) + 1.5 * Math.sin(phase * 2.2 + 0.6))
      const y = amplitude * (4.6 * Math.sin(phase * 1.7 + 0.8) + 1.4 * Math.cos(3 * phase))
      const beat = amplitude * (0.5 + 0.5 * Math.sin(t * (39 + index * 3.1) + index * 2))
      insect.body.setAttribute('transform', String.raw`translate(${x} ${y})`)
      insect.wings?.setAttribute(
        'transform',
        String.raw`translate(-3 -1) rotate(${beat * 13}) scale(1 ${1 - 0.38 * beat}) translate(3 1)`,
      )
    }
    if (active || weight > 0) {
      frame = requestAnimationFrame(hover)
    } else {
      last = 0
    }
  }
  function schedule(delay: number) {
    timer = window.setTimeout(() => {
      timer = undefined
      nod = head.animate(
        [
          { rotate: '0deg' },
          { rotate: '11deg', offset: 0.31 },
          { rotate: '11deg', offset: 0.36 },
          { rotate: '-.8deg', offset: 0.81 },
          { rotate: '0deg' },
        ].map((key) => ({ ...key, easing: 'ease-in-out' })),
        1460,
      )
      nod.onfinish = () => {
        nod = undefined
        if (atBog) {
          schedule(8000 + Math.random() * 7000)
        }
      }
    }, delay)
  }
  function update() {
    fire.toggleAttribute('data-visit', moving)
    if (!moving || !Object.hasOwn(swarm.dataset, 'visible')) {
      cancelAnimationFrame(frame)
      frame = 0
      if (weight) {
        weight = 0
        last = 0
        hover(0)
      }
    } else if (atFell && !frame) {
      frame = requestAnimationFrame(hover)
    }
    if (!moving || !Object.hasOwn(head.dataset, 'visible') || !atBog) {
      window.clearTimeout(timer)
      timer = undefined
      if (!moving || !Object.hasOwn(head.dataset, 'visible')) {
        nod?.cancel()
        nod = undefined
      }
    } else if (!timer && !nod) {
      schedule(380)
    }
  }
  const observer = new IntersectionObserver((entries) => {
    for (const entry of entries) {
      entry.target.toggleAttribute('data-visible', entry.isIntersecting)
    }
    update()
  })
  for (const detail of [fire, swarm, head]) {
    observer.observe(detail)
  }

  return {
    visit(enabled: boolean, fell: boolean, bog: boolean) {
      if (enabled === moving && atFell === fell && atBog === bog) {
        return
      }
      moving = enabled
      atFell = fell
      atBog = bog
      swarm.toggleAttribute('data-visit', moving && fell)
      head.toggleAttribute('data-visit', moving && bog)
      update()
    },
    dispose() {
      observer.disconnect()
      moving = false
      update()
    },
  }
}
