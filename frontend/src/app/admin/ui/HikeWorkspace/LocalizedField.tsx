import { useId, useState, type ReactNode } from 'react'
import { Badge, Box, Button, IconButton, Popover, Stack, Tooltip, Typography } from '@mui/material'
import { LanguageIndicator } from '../LanguageIndicator'
import { adminColor } from '@/admin/palette'
import type { Locale } from '@/i18n/routing'
import messages from '@/admin/messages/en.json'

export function LocalizedField({
  label,
  render,
  errorLocales = [],
  available,
}: {
  available: (locale: Locale) => boolean
  label: string
  render: (locale: Locale) => ReactNode
  errorLocales?: Locale[]
}) {
  const id = useId()
  const [opened, setOpened] = useState<{ locale: 'cs' | 'sv'; anchor: HTMLButtonElement } | null>(
    null,
  )
  function title(locale: Locale) {
    return messages.hikeEditor.translation
      .replace('{language}', messages.entityList.languages[locale])
      .replace('{field}', label)
  }
  return (
    <Stack spacing={0.5}>
      <Stack direction="row" justifyContent="space-between" alignItems="center">
        <Typography color="text.secondary">{label}</Typography>
        <Stack direction="row">
          {(['sv', 'cs'] as const).map((locale) => (
            <Tooltip key={locale} title={title(locale)}>
              <IconButton
                size="small"
                aria-label={title(locale)}
                aria-haspopup="dialog"
                onClick={(event) => {
                  setOpened({ locale, anchor: event.currentTarget })
                }}
              >
                <Badge
                  variant="dot"
                  overlap="circular"
                  anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }}
                  sx={{
                    '& .MuiBadge-badge': {
                      bgcolor: adminColor('readiness', available(locale) ? 'ready' : 'missing'),
                    },
                  }}
                >
                  <LanguageIndicator locale={locale} />
                </Badge>
              </IconButton>
            </Tooltip>
          ))}
        </Stack>
      </Stack>
      {render('en')}
      {errorLocales
        .filter((locale) => locale !== 'en')
        .map((locale) => (
          <Box key={locale}>{render(locale)}</Box>
        ))}
      <Popover
        open={Boolean(opened)}
        anchorEl={opened?.anchor}
        onClose={() => {
          setOpened(null)
        }}
        anchorOrigin={{ horizontal: 'left', vertical: 'bottom' }}
        slotProps={{ paper: { role: 'dialog', 'aria-labelledby': id } }}
      >
        {opened && (
          <Stack spacing={1.5} sx={{ p: 2, width: 'min(24rem,85vw)' }}>
            <Typography id={id}>{title(opened.locale)}</Typography>
            {render(opened.locale)}
            <Button
              size="small"
              onClick={() => {
                setOpened(null)
              }}
            >
              {messages.globalSearch.close}
            </Button>
          </Stack>
        )}
      </Popover>
    </Stack>
  )
}
