import express from 'express';
import { acceptInvite, getMyInvite, previewInvite, removeContact, resetMyInvite } from '../controllers/contactController.js';
import { protectRoute } from '../middleware/auth.js';
import { inviteLimiter, messageLimiter } from '../middleware/rateLimit.js';

const contactRouter = express.Router();

contactRouter.get("/invite", protectRoute, getMyInvite);
contactRouter.post("/invite/reset", protectRoute, messageLimiter, resetMyInvite);
contactRouter.post("/accept", protectRoute, messageLimiter, acceptInvite);
contactRouter.get("/invite/:code", inviteLimiter, previewInvite);
contactRouter.delete("/:id", protectRoute, removeContact);

export default contactRouter;
