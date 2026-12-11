import { defineHandler } from "nuxt/server";
import {useServerUsers} from "#server/utils/core/useServerUsers";

// nuxt-authorization resolves the current user through `event.context.$authorization` on every request.
export default defineHandler((event) => {
	event.context.$authorization = {
		resolveServerUser: async () => {
			const session = await getUserSession(event);
			return await useServerUsers().getDbUserFromId(session.user?.id);
		},
	};
});
