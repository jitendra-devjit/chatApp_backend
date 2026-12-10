import express from 'express';
import { protectRoute } from '../middleware/auth.js';
import { getCallUsage, getIceServers, hasTurnServer, maxCallMinutes } from '../lib/calls.js';

const callRouter = express.Router();

// the STUN and TURN servers a browser needs to set up a call.
// `relay` says whether a TURN server is among them, without one many phone networks cannot connect
callRouter.get("/ice", protectRoute, async (req, res) => {
    const iceServers = await getIceServers();
    const { exceeded } = await getCallUsage();
    res.set("Cache-Control", "no-store");
    // maxMinutes: a call ends by itself after this long. monthlyLimitReached: no relay is handed out until next month
    res.json({ success: true, iceServers, relay: hasTurnServer(iceServers), maxMinutes: maxCallMinutes(), monthlyLimitReached: exceeded });
});

// how many hours of calls this month, against the limit that keeps the relay free of charge
callRouter.get("/usage", protectRoute, async (req, res) => {
    const { hours, limit, exceeded } = await getCallUsage();
    res.json({ success: true, hours: Math.round(hours * 10) / 10, limit, exceeded });
});

export default callRouter;
