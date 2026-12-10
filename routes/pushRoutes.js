import express from 'express';
import { getKey, subscribe, unsubscribe } from '../controllers/pushController.js';
import { protectRoute } from '../middleware/auth.js';
import { messageLimiter } from '../middleware/rateLimit.js';

const pushRouter = express.Router();

pushRouter.get("/key", protectRoute, getKey);
pushRouter.post("/subscribe", protectRoute, messageLimiter, subscribe);
pushRouter.post("/unsubscribe", protectRoute, messageLimiter, unsubscribe);

export default pushRouter;
