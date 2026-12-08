/** Where Patch has died since the page was opened. Not saved. */

export interface Bug {
  levelId: string;
  x: number;
  y: number;
  n: number;
}

export class BugLog {
  private bugs: Bug[] = [];

  add(levelId: string, x: number, y: number): Bug {
    const bug = { levelId, x, y, n: this.bugs.length + 1 };
    this.bugs.push(bug);
    return bug;
  }

  forLevel(levelId: string): Bug[] {
    return this.bugs.filter((bug) => bug.levelId === levelId);
  }
}

export const bugLog = new BugLog();
