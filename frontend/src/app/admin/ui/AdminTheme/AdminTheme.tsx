'use client'

import { useLayoutEffect, useRef } from 'react'
import { createTheme, ThemeProvider, ScopedCssBaseline } from '@mui/material'
import styles from './AdminTheme.module.scss'

import { adminColors, adminControlOutline, adminOverlaySurface } from '@/admin/palette'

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

const adminText = {
  compact: { fontSize: '0.875rem', lineHeight: 1.4 },
  secondary: { fontSize: '0.875rem', lineHeight: 1.4 },
  body: { fontSize: '1rem', lineHeight: 1.5 },
  relationship: { fontSize: '1rem', lineHeight: 1.4 },
  panel: { fontSize: '1.125rem', lineHeight: 1.4, fontWeight: 500 },
  section: { fontSize: '1.25rem', lineHeight: 1.4, fontWeight: 500 },
  title: { fontSize: '1.5rem', lineHeight: 1.35, fontWeight: 500 },
} as const

const buttonSizes = {
  sizeSmall: {
    ...adminText.secondary,
    minHeight: 'var(--admin-small-button-height)',
    paddingBlock: 0,
    paddingInline: 10,
  },
  sizeMedium: {
    ...adminText.body,
    minHeight: 'var(--admin-touch-target)',
    paddingBlock: 0,
    paddingInline: 16,
  },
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
    fontFamily: 'var(--font-admin-roboto), "Helvetica", "Arial", sans-serif',
    h5: adminText.title,
    h6: adminText.section,
    subtitle1: adminText.panel,
    subtitle2: { ...adminText.body, fontWeight: 500 },
    body1: adminText.body,
    body2: adminText.secondary,
    caption: adminText.secondary,
    overline: { ...adminText.compact, textTransform: 'none' },
    button: { ...adminText.body, fontWeight: 500, textTransform: 'none' },
    listingName: adminText.panel,
    listingRelationship: adminText.relationship,
    listingMetadata: adminText.secondary,
  },
  components: {
    MuiAccordion: { defaultProps: { disableGutters: true } },
    MuiAccordionSummary: {
      styleOverrides: {
        root: {
          // Preserve the native button font used by the text chevron before MUI v9.
          font: 'revert',
          '&.Mui-disabled': { opacity: 1 },
        },
      },
    },
    MuiAlert: {
      styleOverrides: {
        root: ({ ownerState, theme }) => {
          const severity = ownerState.color ?? ownerState.severity ?? 'success'
          return {
            ...theme.typography.body1,
            '--admin-alert-severity': `var(--mui-palette-Alert-${severity}IconColor)`,
            display: 'flex',
            alignItems: 'flex-start',
            gap: theme.spacing(1.25),
            padding: theme.spacing(1, 1.5),
            backgroundColor: 'var(--mui-palette-background-default)',
            color: `var(--mui-palette-Alert-${severity}Color)`,
            borderRadius: theme.shape.borderRadius,
            minWidth: 0,
            overflowWrap: 'anywhere',
            [theme.breakpoints.down('sm')]: { flexWrap: 'wrap' },
          }
        },
        outlined: { borderColor: adminControlOutline },
        icon: {
          color: 'var(--admin-alert-severity)',
          opacity: 1,
          fontSize: 20,
          margin: 0,
          padding: '2px 0',
        },
        message: { minWidth: 0, flex: '1 1 10rem', padding: 0 },
        action: {
          flexShrink: 0,
          alignSelf: 'center',
          alignItems: 'center',
          margin: 0,
          padding: 0,
          '& .MuiButtonBase-root': { whiteSpace: 'nowrap' },
        },
      },
    },
    MuiDialog: {
      styleOverrides: {
        paper: {
          minWidth: 'min(600px, calc(100% - 64px))',
          backgroundImage: 'none',
          backgroundColor: adminOverlaySurface,
        },
      },
    },
    MuiDialogTitle: {
      styleOverrides: {
        root: ({ theme }) => ({ ...theme.typography.h6, paddingBlockStart: theme.spacing(1.5) }),
      },
    },
    MuiDialogContentText: {
      styleOverrides: { root: ({ theme }) => ({ ...theme.typography.body1 }) },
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
        ...buttonSizes,
        sizeLarge: buttonSizes.sizeMedium,
        startIcon: {
          marginInline: '0 6px',
          '& > *:nth-of-type(1)': { fontSize: 'var(--admin-button-icon-size)' },
        },
        endIcon: {
          marginInline: '6px 0',
          '& > *:nth-of-type(1)': { fontSize: 'var(--admin-button-icon-size)' },
        },
        root: ({ ownerState }) => ({
          alignSelf: 'flex-start',
          width: ownerState.fullWidth ? '100%' : 'fit-content',
          maxWidth: '100%',
          boxSizing: 'border-box',
          fontWeight: 500,
          '--admin-button-icon-size': ownerState.size === 'small' ? '16px' : '18px',
          '& :is(.MuiButton-startIcon, .MuiButton-endIcon) > svg': {
            width: 'var(--admin-button-icon-size)',
            height: 'var(--admin-button-icon-size)',
          },
          ...(ownerState.size === 'small' && {
            '@media (pointer: coarse)': {
              '&::after': {
                content: '""',
                position: 'absolute',
                insetInline: 0,
                insetBlock:
                  'calc((var(--admin-small-button-height) - var(--admin-touch-target)) / 2)',
              },
            },
          }),
        }),
      },
    },
    MuiToggleButton: {
      styleOverrides: { ...buttonSizes, sizeLarge: buttonSizes.sizeMedium },
    },
    MuiChip: {
      defaultProps: { size: 'small' },
      styleOverrides: {
        root: ({ ownerState, theme }) =>
          ownerState.size === 'small' ? adminText.compact : theme.typography.body2,
      },
    },
    MuiTabs: {
      defaultProps: { variant: 'scrollable', scrollButtons: 'auto' },
      styleOverrides: {
        root: { minWidth: 0 },
        scroller: { overscrollBehaviorInline: 'contain' },
        list: { flexWrap: 'nowrap' },
      },
    },
    MuiTab: {
      styleOverrides: {
        root: ({ theme }) => ({
          ...theme.typography.button,
          flexShrink: 0,
          minWidth: 0,
          maxWidth: 'none',
          whiteSpace: 'nowrap',
        }),
      },
    },
    MuiTableCell: {
      styleOverrides: {
        root: ({ theme, ownerState }) =>
          ownerState.variant === 'head'
            ? { ...theme.typography.body2, fontWeight: theme.typography.fontWeightMedium }
            : theme.typography.body1,
      },
    },
    MuiTooltip: {
      styleOverrides: { tooltip: ({ theme }) => ({ ...theme.typography.body2 }) },
    },
    MuiTextField: {
      defaultProps: { fullWidth: true, size: 'small', variant: 'outlined' },
      styleOverrides: {
        root: { minWidth: 0, rowGap: 'var(--admin-field-helper-gap)' },
      },
    },
    MuiSelect: {
      styleOverrides: {
        outlined: ({ ownerState }) => (ownerState.multiple ? {} : { height: '1lh' }),
      },
    },
    MuiAutocomplete: { defaultProps: { size: 'small' } },
    MuiRadio: {
      styleOverrides: {
        root: {
          // MUI scales the outgoing and incoming dots independently. Switch both in one frame.
          '& .MuiSvgIcon-root': { transition: 'none' },
        },
      },
    },
    MuiFormLabel: {
      styleOverrides: {
        root: ({ theme }) => ({
          fontWeight: theme.typography.fontWeightRegular,
          '&.Mui-required': { fontWeight: theme.typography.fontWeightMedium },
          '&.Mui-required:not(.Mui-focused, .Mui-error, .Mui-disabled)': {
            color: 'var(--mui-palette-text-primary)',
          },
        }),
        asterisk: { display: 'none' },
      },
    },
    MuiTypography: {
      styleOverrides: {
        root: ({ theme }) => ({
          '&[data-required-label]': {
            fontWeight: theme.typography.fontWeightMedium,
            color: 'var(--mui-palette-text-primary)',
          },
        }),
      },
    },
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
      // A placeholder keeps native textarea value state available to the shared outline style.
      defaultProps: { placeholder: ' ' },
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
    MuiFormHelperText: {
      styleOverrides: {
        root: ({ theme }) => ({
          ...theme.typography.body2,
          fontWeight: theme.typography.fontWeightRegular,
          overflowWrap: 'anywhere',
          '&.Mui-disabled:not(.Mui-error)': { color: 'var(--mui-palette-text-secondary)' },
        }),
        contained: { marginInline: 0, marginTop: 0 },
      },
    },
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

        className={`admin-theme ${styles.viewport}`}
      >
        {children}
      </ScopedCssBaseline>
    </ThemeProvider>
  )
}
