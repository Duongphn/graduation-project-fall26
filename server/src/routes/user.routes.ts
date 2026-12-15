import { Router } from 'express';
import { requireActor } from '../middlewares/require-actor.js';
import { userAvatarUpload } from '../middlewares/upload.middleware.js';
import { AddressController } from '../controllers/address.controller.js';
import { ChildProfileController } from '../controllers/child-profile.controller.js';
import { UsersController } from '../controllers/user.controller.js';
import { AddressService } from '../services/address.service.js';
import { ChildProfileService } from '../services/child-profile.service.js';
import type { UsersService } from '../services/user.service.js';

export function createUsersRouter(
  service: UsersService,
  addressService: AddressService = new AddressService(),
  controller: UsersController = new UsersController(service),
  addressController: AddressController = new AddressController(addressService),
  childProfileService: ChildProfileService = new ChildProfileService(),
  childProfileController: ChildProfileController = new ChildProfileController(childProfileService),
): Router {
  const router = Router();

  router.use(requireActor);

  router.get('/profile', controller.getProfile);
  router.patch('/profile', controller.updateProfile);
  router.post('/avatar', userAvatarUpload, controller.uploadAvatar);

  // Sổ địa chỉ giao nhận (UC03)
  router.get('/addresses', addressController.list);
  router.post('/addresses', addressController.create);
  router.patch('/addresses/:addressId', addressController.update);
  router.delete('/addresses/:addressId', addressController.remove);

  // Hồ sơ trẻ em để cá nhân hóa tra cứu đồ chơi & gợi ý AI
  router.get('/child-profiles', childProfileController.list);
  router.post('/child-profiles', childProfileController.create);
  router.patch('/child-profiles/:childId', childProfileController.update);
  router.delete('/child-profiles/:childId', childProfileController.remove);

  return router;
}
