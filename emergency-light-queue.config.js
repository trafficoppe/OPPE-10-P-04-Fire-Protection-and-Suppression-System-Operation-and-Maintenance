// Pilot settings for emergency-light-queue.html (no login, results go to the review queue).
// GAS_URL must be the DEDICATED queue deployment created by anin.nak (not AKfycby6, not the Mahidol bridge).
// While it is empty the page refuses to send anything (fails closed).
window.EMERGENCY_LIGHT_QUEUE_CONFIG=Object.freeze({
 GAS_URL:'',
 DEPTS:['traffic']
});
