/** Requests can be answered out of order: an answer never replaces one that was asked for later. */
export function createAnswerOrder() {
  let asked = 0;
  let taken = 0;

  return {
    /** Call when asking; the result says, once answered, whether to use the answer. */
    ask(): () => boolean {
      asked += 1;
      const turn = asked;
      return () => {
        if (turn < taken) return false;
        taken = turn;
        return true;
      };
    },
  };
}
