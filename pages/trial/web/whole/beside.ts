/** An app with pages of its own takes the account pages alone, at /account. */
import * as api from "./api.gen.js";
import { accountPages } from "../../../src/beside.js";
import { words } from "./words.js";

accountPages({ name: "Trial", letter: "T", api, words });
