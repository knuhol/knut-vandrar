'use client'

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
    listingName: { fontSize: '1.125rem', lineHeight: 1.4, fontWeight: 500 },
    listingRelationship: { fontSize: '1rem', lineHeight: 1.4 },
    listingMetadata: { fontSize: '0.9375rem', lineHeight: 1.4 },
    fontFamily: 'var(--font-admin-roboto), "Helvetica", "Arial", sans-serif',
  },
  components: {
    MuiButton: {
      defaultProps: { variant: 'contained' },
      styleOverrides: { root: { alignSelf: 'flex-start', width: 'fit-content', maxWidth: '100%' } },
    },
    MuiTextField: { defaultProps: { fullWidth: true } },
  },
})

export function AdminTheme({ children }: { children: React.ReactNode }) {
  return (
    <ThemeProvider theme={theme}>
      <ScopedCssBaseline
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
