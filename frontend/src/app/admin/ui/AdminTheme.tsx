'use client'

import { createTheme, ThemeProvider, ScopedCssBaseline } from '@mui/material'

import { adminColors } from '@/admin/palette'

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
