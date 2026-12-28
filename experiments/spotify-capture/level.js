const FLOOR_DB = -99;
const THRESHOLD_DB = -60;
const TEST_SECONDS = 60;
const PASS_SECONDS = 57;

function toDbfs(meanSquare) {
  return Math.max(FLOOR_DB, 10 * Math.log10(meanSquare));
}

// Returns a function that takes one second's mean square and returns what to display.
// The verdict covers the first 60 seconds and then stays on the badge.
function createTally() {
  let seconds = 0;
  let loud = 0;
  return (meanSquare) => {
    const db = toDbfs(meanSquare);
    const now = `now ${Math.round(db)} dBFS`;
    if (seconds < TEST_SECONDS) {
      seconds++;
      if (db > THRESHOLD_DB) loud++;
    }
    const count = `${loud}/${seconds} s above ${THRESHOLD_DB} dBFS`;
    if (seconds < TEST_SECONDS) {
      return { badge: String(Math.round(db)), title: `${count}, ${now}` };
    }
    const verdict = loud >= PASS_SECONDS ? 'OK' : 'LOW';
    return { badge: verdict, title: `${verdict}: ${count}, ${now}` };
  };
}
