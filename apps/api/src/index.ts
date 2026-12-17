import { createApp, type WorkerBindings } from './app.js';

const { app } = createApp();

export default {
  fetch: app.fetch,

  async queue(batch: MessageBatch, _env: WorkerBindings) {
    for (const message of batch.messages) {
      console.log(
        JSON.stringify({
          level: 'info',
          event: 'queue.message.received',
          id: message.id,
          body: message.body,
        })
      );
      message.ack();
    }
  },

  async scheduled(controller: ScheduledController, _env: WorkerBindings) {
    console.log(
      JSON.stringify({
        level: 'info',
        event: 'cron.triggered',
        cron: controller.cron,
        scheduledTime: controller.scheduledTime,
      })
    );
  },
};
