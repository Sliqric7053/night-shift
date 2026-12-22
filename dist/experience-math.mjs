// Results use the same centiseconds the rider sees, avoiding floating point
// subtraction and handling crossings such as 0:59.98 -> 1:00.01.
export function centiseconds(time) {
  const match = /^(\d+):(\d\d)\.(\d\d)$/.exec(time);
  return match ? 6000 * Number(match[1]) + 100 * Number(match[2]) + Number(match[3]) : null;
}

export function ghostResult(previous, current, record) {
  const first = centiseconds(previous), last = centiseconds(current);
  if (first === null || last === null) {
    return {heading:'Time set', line:'Your first ghost is ready to race.', compare:false};
  }
  const diff = last - first;
  if (!diff) {
    return {
      heading:record ? 'New best' : 'Delivered',
      line:record ? 'Ahead by less than 0.01 s.' : 'Matched your ghost to the hundredth.',
      compare:true
    };
  }
  return {
    heading:record ? 'New best' : 'Delivered',
    line:(Math.abs(diff)/100).toFixed(2) + (diff < 0 ? ' s faster than your ghost.' : ' s behind your ghost.'),
    compare:true
  };
}

export function approach(distance, length) {
  if (!Number.isFinite(distance) || !(length > 0)) return 0;
  return Math.min(1, Math.max(0, 1 - distance / length));
}
