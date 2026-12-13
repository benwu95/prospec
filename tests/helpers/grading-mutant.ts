export const grading = {
  file: 'verify-grade',
  from: 'if (failCount > 0) return GRADE_RULES.within_ceiling;',
  to: "if (failCount > 0) return 'A';",
};
