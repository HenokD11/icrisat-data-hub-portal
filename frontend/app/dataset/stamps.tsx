/** Status and access as stamps: the word always shows; access has a solid rule, status a double one. */
import { ACCESS, type Dataset, STATUS } from "./words";

export function StatusStamp({ status }: { status: Dataset["status"] }) {
  return <span className={`badge status ${status}`}>{STATUS[status]}</span>;
}

export function AccessStamp({ level }: { level: keyof typeof ACCESS }) {
  return <span className={`badge access ${level}`}>{ACCESS[level].word}</span>;
}
