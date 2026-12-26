/** Quote a cell and stop Excel from running text such as "=cmd()" as a formula. */
export function csvCell(value: string): string {
  const isFormula = /^[=@\t\r]/.test(value) || (/^[+-]/.test(value) && !/^[+-][\d\s().-]*$/.test(value));
  return `"${(isFormula ? `'${value}` : value).replace(/"/g, '""')}"`;
}
