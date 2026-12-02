'use client'

import { useLayoutEffect, useRef } from 'react'
import { createTheme, ThemeProvider, ScopedCssBaseline } from '@mui/material'

import { adminColors } from '@/admin/palette'

declare module '@mui/material/styles' {
  interface TypographyVariants {
    listingName: React.CSSProperties
    listingRelationship: React.CSSProperties
    listingMetadata: React.CSSProperties
  }

  interface TypographyVariantsOptions {
    listingName?: React.CSSProperties
    listingRelationship?: React.CSSProperties
    listingMetadata?: React.CSSProperties
  }
}

declare module '@mui/material/Typography' {
  interface TypographyPropsVariantOverrides {
    listingName: true
    listingRelationship: true
    listingMetadata: true
  }
}

const theme = createTheme({
  cssVariables: {
    nativeColor: true,
    rootSelector: '.admin-theme',
    colorSchemeSelector: '.admin-theme',
  },
  admin: adminColors,
  palette: { mode: 'dark' },
  typography: {
    button: { textTransform: 'none' },
    listingName: { fontSize: '1.125rem', lineHeight: 1.4, fontWeight: 500 },
    listingRelationship: { fontSize: '1rem', lineHeight: 1.4 },
    listingMetadata: { fontSize: '0.9375rem', lineHeight: 1.4 },
    fontFamily: 'var(--font-admin-roboto), "Helvetica", "Arial", sans-serif',
  },
  components: {
    MuiAccordion: { defaultProps: { disableGutters: true } },
    MuiAlert: {
      styleOverrides: {
        root: ({ theme }) => ({ ...theme.typography.body1, minWidth: 0, overflowWrap: 'anywhere' }),
        message: { minWidth: 0, width: '100%' },
      },
    },
    MuiDialog: {
      styleOverrides: {
        paper: {
          minWidth: 'min(600px, calc(100% - 64px))',
          backgroundImage: 'none',
          backgroundColor:
            'color-mix(in srgb, var(--admin-neutral-accent) 16%, var(--mui-palette-background-paper))',
        },
      },
    },
    MuiDialogTitle: {
      styleOverrides: { root: ({ theme }) => ({ paddingBlockStart: theme.spacing(1.5) }) },
    },
    MuiDialogActions: {
      defaultProps: { disableSpacing: true },
      styleOverrides: {
        root: ({ theme }) => ({
          padding: theme.spacing(1, 3, 2),
          gap: theme.spacing(1),
          flexWrap: 'wrap',
        }),
      },
    },
    MuiIconButton: {
      styleOverrides: {
        root: ({ ownerState }) =>
          ownerState.size === 'small'
            ? {}
            : {
                minWidth: 'var(--admin-touch-target)',
                minHeight: 'var(--admin-touch-target)',
              },
      },
    },
    MuiButton: {
      defaultProps: { variant: 'outlined' },
      styleOverrides: {
        root: ({ ownerState }) => ({
          alignSelf: 'flex-start',
          width: ownerState.fullWidth ? '100%' : 'fit-content',
          maxWidth: '100%',
          minHeight: ownerState.size === 'small' ? undefined : 'var(--admin-touch-target)',
        }),
      },
    },
    MuiChip: { defaultProps: { size: 'small' } },
    MuiTextField: {
      defaultProps: { fullWidth: true, size: 'small', variant: 'outlined' },
      styleOverrides: {
        root: ({ theme }) => ({
          minWidth: 0,
          rowGap: theme.spacing(0.5),
        }),
      },
    },
    MuiSelect: {
      styleOverrides: {
        outlined: ({ ownerState }) => (ownerState.multiple ? {} : { height: '1lh' }),
      },
    },
    MuiAutocomplete: { defaultProps: { size: 'small' } },
    MuiInputLabel: {
      defaultProps: { shrink: true },
      styleOverrides: {
        root: {
          position: 'static',
          transform: 'none',
          maxWidth: 'none',
          whiteSpace: 'normal',
          overflow: 'visible',
          pointerEvents: 'auto',
        },
      },
    },
    MuiOutlinedInput: {
      styleOverrides: {
        root: {
          minWidth: 0,
          backgroundColor: 'var(--mui-palette-background-default)',
          '&:not(:has(textarea))': { minHeight: 'var(--admin-field-height)' },
        },
        input: { minWidth: 0 },
        notchedOutline: { '& legend': { width: 0 } },
      },
    },
    MuiFormHelperText: { styleOverrides: { contained: { marginInline: 0, marginTop: 0 } } },
  },
})

export function AdminTheme({ children }: { children: React.ReactNode }) {
  const viewport = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const visual = window.visualViewport
    if (!visual) {
      return
    }
    const update = () => {
      const style = viewport.current?.style
      style?.setProperty('--viewport-left', `${String(visual.offsetLeft)}px`)
      style?.setProperty('--viewport-top', `${String(visual.offsetTop)}px`)
      style?.setProperty('--viewport-width', `${String(visual.width)}px`)
      style?.setProperty('--viewport-height', `${String(visual.height)}px`)
    }
    update()
    visual.addEventListener('resize', update)
    visual.addEventListener('scroll', update)
    return () => {
      visual.removeEventListener('resize', update)
      visual.removeEventListener('scroll', update)
    }
  }, [])
  return (
    <ThemeProvider theme={theme}>
      <ScopedCssBaseline
        ref={viewport}
        enableColorScheme
        className="admin-theme"
        sx={{
          minHeight: '100svh',
          display: 'flex',
          flexDirection: 'column',
          bgcolor: 'background.default',
        }}
      >
        {children}
      </ScopedCssBaseline>
    </ThemeProvider>
  )
}
