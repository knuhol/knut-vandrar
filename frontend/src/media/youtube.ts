export function youtubeId(url: string) {
  const parsed = URL.parse(url)

  if (!parsed) {
    return undefined
  }

  if (parsed.hostname === 'youtu.be') {
    const id = parsed.pathname.slice(1).split('/')[0]
    return id && /^[\w-]{11}$/.test(id) ? id : undefined
  }

  if (
    ![
      'youtube.com',
      'www.youtube.com',
      'm.youtube.com',
      'youtube-nocookie.com',
      'www.youtube-nocookie.com',
    ].includes(parsed.hostname)
  ) {
    return undefined
  }

  const id = parsed.searchParams.get('v') ?? parsed.pathname.split('/').at(-1)

  return id && /^[\w-]{11}$/.test(id) ? id : undefined
}
