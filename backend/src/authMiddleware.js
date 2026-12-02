export function getBearerToken(req) {
  const header = req.get("Authorization") || "";
  const [scheme, token] = header.split(" ");

  if (scheme !== "Bearer" || !token) {
    return "";
  }

  return token.trim();
}

export function createRequireAuth(sessionService, userService = null) {
  return async function requireAuth(req, res, next) {
    try {
      const token = getBearerToken(req);
      const session = await sessionService.verifyToken(token);

      if (!session) {
        return res.status(401).json({
          message: "登录已失效，请重新登录。"
        });
      }

      if (userService && session.user?.id) {
        const latestUser = await userService.validateUserActive(session.user.id);
        if (!latestUser) {
          return res.status(401).json({
            message: "账号不存在、已停用或关联角色已被禁用。"
          });
        }
        session.user = latestUser;
      }

      req.auth = { token, session };
      return next();
    } catch (error) {
      return next(error);
    }
  };
}

export function requireSuperAdmin(req, res, next) {
  if (req.auth?.session?.user?.role !== "super_admin") {
    return res.status(403).json({
      message: "需要超级管理员权限。"
    });
  }

  return next();
}
