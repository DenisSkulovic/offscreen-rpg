/** Whether one job transaction told its consumer the job's end; a rerun of its body starts over. */
export class JobNoticeState {
  finished = false;
}
