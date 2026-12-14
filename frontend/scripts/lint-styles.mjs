import stylelint from 'stylelint'

// The CLI glob silently skips dotfiles and entire paths below hidden directories.
const result = await stylelint.lint({
  files: ['src/**/*.{scss,css}'],
  globbyOptions: { dot: true },
  ignoreDisables: true,
  quiet: !process.argv.includes('--warnings'),
  formatter: 'string',
})

if (result.report) {
  process.stderr.write(result.report)
}
if (result.errored) {
  process.exitCode = 1
}
