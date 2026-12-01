import { describe, it, expect } from 'vitest';
import { buildElevationCommand } from '../src/main/windows/elevationCommand';

describe('buildElevationCommand', () => {
  it('quotes a path that contains spaces', () => {
    const cmd = buildElevationCommand('C:\\Program Files\\Veyra\\Veyra.exe', []);
    expect(cmd).toBe("Start-Process -FilePath 'C:\\Program Files\\Veyra\\Veyra.exe' -Verb RunAs");
  });

  it('passes arguments as an array literal, never as raw concatenation', () => {
    const cmd = buildElevationCommand('C:\\Veyra\\Veyra.exe', ['C:\\My App\\app.asar', '--flag']);
    expect(cmd).toContain('-ArgumentList @(');
    expect(cmd).toContain("'C:\\My App\\app.asar'");
    expect(cmd).toContain("'--flag'");
    expect(cmd).not.toContain('-ArgumentList @C:');
  });

  it('doubles single quotes in the executable path and arguments', () => {
    const cmd = buildElevationCommand("C:\\O'Brien\\Veyra.exe", ["C:\\it's here\\app"]);
    expect(cmd).toContain("'C:\\O''Brien\\Veyra.exe'");
    expect(cmd).toContain("'C:\\it''s here\\app'");
    // No unescaped single quote may remain inside the quoted literals.
    const literals = cmd.match(/'[^']*(?:''[^']*)*'/g) ?? [];
    expect(literals.length).toBeGreaterThan(0);
    for (const literal of literals) {
      const inner = literal.slice(1, -1);
      expect(inner.replace(/''/g, '')).not.toContain("'");
    }
  });

  it('omits -ArgumentList when there are no arguments', () => {
    const cmd = buildElevationCommand('C:\\Veyra\\Veyra.exe', []);
    expect(cmd).not.toContain('-ArgumentList');
    expect(cmd).toContain('-Verb RunAs');
  });
});
