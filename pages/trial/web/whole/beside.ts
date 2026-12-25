/** An app with pages of its own takes the account pages alone, at /account. */
import * as api from "./api.gen.js";
import { accountPages } from "@cplieger/ui/pages/account";
import { words } from "./words.js";

accountPages({ name: "Trial", letter: "T", api, words });
