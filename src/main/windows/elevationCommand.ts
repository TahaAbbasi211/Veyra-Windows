/** Quote a single PowerShell single-quoted literal. */
function quote(value: string): string {
  return `'${value.replace(/'/g, "''")}'`;
}

/**
 * Build the `Start-Process ... -Verb RunAs` command used to relaunch Veyra
 * elevated. Pure so quoting can be unit-tested without spawning PowerShell.
 *
 * Arguments are passed as an array literal via `-ArgumentList @(...)`; raw
 * string concatenation is never used. With no arguments, `-ArgumentList` is
 * omitted entirely.
 */
export function buildElevationCommand(exePath: string, args: string[]): string {
  const argList =
    args.length > 0 ? ` -ArgumentList @(${args.map((arg) => quote(arg)).join(',')})` : '';
  return `Start-Process -FilePath ${quote(exePath)}${argList} -Verb RunAs`;
}
