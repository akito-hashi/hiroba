import { winsMarks } from '../src/ui/render';

describe('winsMarks', () => {
  test.each([
    [0, 3, '○○○'],
    [2, 3, '●●○'],
    [1, 2, '●○'],
    [0, 5, '○○○○○'],
    [9, 3, '●●●'],
  ])('%s勝（%s本先取）は %s', (wins, target, marks) => {
    expect(winsMarks(wins, target)).toBe(marks);
  });
});
