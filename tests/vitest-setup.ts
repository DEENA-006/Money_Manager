import ta from "@/messages/ta.json";
import hi from "@/messages/hi.json";
import { registerClientMessages, type Messages } from "@/lib/i18n/client";
import { registerNodePdfFontLoader } from "@/lib/export/node-font-loader";

registerClientMessages("ta", ta as Messages);
registerClientMessages("hi", hi as Messages);
registerNodePdfFontLoader();
