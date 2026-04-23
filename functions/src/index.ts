import { setGlobalOptions } from "firebase-functions";
import { onDocumentWritten } from "firebase-functions/v2/firestore";
import * as admin from "firebase-admin";

admin.initializeApp();

setGlobalOptions({ maxInstances: 10 });

/**
 * Utility to send push notifications to a user or group of users by their ID(s).
 */
async function sendPushNotification(userIds: string | string[], title: string, body: string, data?: any) {
  const ids = Array.isArray(userIds) ? userIds : [userIds];
  if (ids.length === 0) return;

  const tokens: string[] = [];
  
  // Fetch all tokens for the target users
  for (const uid of ids) {
    const userDoc = await admin.firestore().collection("users").doc(uid).get();
    const userData = userDoc.data();
    if (userData?.fcmTokens && Array.isArray(userData.fcmTokens)) {
      tokens.push(...userData.fcmTokens);
    }
  }

  if (tokens.length === 0) {
    console.log(`No FCM tokens found for users: ${ids.join(", ")}`);
    return;
  }

  const message: admin.messaging.MulticastMessage = {
    tokens,
    notification: { title, body },
    data: data || {},
    android: { priority: "high" },
    apns: { payload: { aps: { contentAvailable: true, sound: "default" } } },
  };

  try {
    const response = await admin.messaging().sendEachForMulticast(message);
    console.log(`Successfully sent ${response.successCount} messages; ${response.failureCount} failed.`);
    
    // Cleanup invalid tokens
    if (response.failureCount > 0) {
      // Logic for token cleanup could be implemented here
    }
  } catch (error) {
    console.error("Error sending FCM message:", error);
  }
}

/**
 * Main trigger for job-related notifications.
 */
export const onJobWritten = onDocumentWritten("jobs/{jobId}", async (event) => {
  const snapshot = event.data;
  if (!snapshot) return;

  const jobBefore = snapshot.before?.data();
  const jobAfter = snapshot.after?.data();

  if (!jobAfter) return; // Deleted

  const jobId = event.params.jobId;

  // 1. Job Assignment (New workers added)
  const beforeWorkers = jobBefore?.assignedWorkerIds || [];
  const afterWorkers = jobAfter.assignedWorkerIds || [];
  const newWorkers = afterWorkers.filter((id: string) => !beforeWorkers.includes(id));
  
  if (newWorkers.length > 0) {
    await sendPushNotification(newWorkers, "New Job Assigned", "You have been assigned a new job request.", { jobId, type: "assignment" });
  }

  // 2. Worker Response
  if (jobBefore && jobAfter.workerStatuses) {
    for (const [workerId, status] of Object.entries(jobAfter.workerStatuses)) {
      if (jobBefore.workerStatuses?.[workerId] !== status) {
        await sendPushNotification(jobAfter.managerId, "Worker Response", `A worker has ${status} the job for ${jobAfter.customerName}.`, { jobId, workerId, status });
      }
    }
  }

  // 3. Delivery Assignment
  if (jobAfter.deliveryBoyId && jobBefore?.deliveryBoyId !== jobAfter.deliveryBoyId) {
    await sendPushNotification(jobAfter.deliveryBoyId, "Delivery Assigned", `You have been assigned a delivery task for ${jobAfter.customerName}.`, { jobId, type: "delivery_assignment" });
  }

  // 4. Delivery Boy Acceptance
  if (jobAfter.deliveryConfirmedByBoy && !jobBefore?.deliveryConfirmedByBoy) {
    await sendPushNotification(jobAfter.managerId, "Delivery Accepted", `The delivery boy has accepted the task for ${jobAfter.customerName}.`, { jobId });
  }

  // 5. Pickup Started
  if (jobAfter.status === "delivery_pickup_started" && jobBefore?.status !== "delivery_pickup_started") {
    await sendPushNotification(jobAfter.managerId, "Pickup Started", `The delivery boy has started pickup for ${jobAfter.customerName}.`, { jobId });
  }

  // 6. Delivery Completed (Destination reached)
  if (jobAfter.status === "delivery_destination_reached" && jobBefore?.status !== "delivery_destination_reached") {
    await sendPushNotification(jobAfter.managerId, "Delivery Completed", `The harvest has reached the destination for ${jobAfter.customerName}.`, { jobId });
  }

  // 7. Harvest Started
  if (jobAfter.status === "harvest_started" && jobBefore?.status !== "harvest_started") {
    await sendPushNotification(jobAfter.managerId, "Harvest Started", `The team has started harvesting at ${jobAfter.customerName}.`, { jobId });
  }

  // 8. Work Completed
  if (jobAfter.status === "completed" && jobBefore?.status !== "completed") {
    // Notify Manager
    await sendPushNotification(jobAfter.managerId, "Work Completed", `The job for ${jobAfter.customerName} has been completed.`, { jobId });
    
    // Notify all Finance Managers
    const financeManagers = await admin.firestore().collection("users").where("role", "==", "finance_manager").get();
    const financeIds = financeManagers.docs.map(doc => doc.id);
    await sendPushNotification(financeIds, "Work Completed", `Harvest settlement required for ${jobAfter.customerName}.`, { jobId });
  }

  // 9. Payment Completed (Salary Paid)
  if (jobBefore && jobAfter.workerPaymentStatuses) {
    for (const [workerId, payInfo] of Object.entries(jobAfter.workerPaymentStatuses)) {
      const info = payInfo as any;
      const prevInfo = jobBefore.workerPaymentStatuses?.[workerId] as any;
      if (info.status === "fully_paid" && prevInfo?.status !== "fully_paid") {
        await sendPushNotification(workerId, "Payment Received", `Your payment for ${jobAfter.customerName} has been processed.`, { jobId });
      }
    }
  }
});
