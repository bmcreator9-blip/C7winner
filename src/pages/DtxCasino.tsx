import UONOStyle from "@/components/casino/UONOStyle";
import DtxHomePage from "@/pages/dtx/DtxHomePage";

const USE_NEW_HOME = true;

export default function DtxCasino() {
  return USE_NEW_HOME ? <DtxHomePage /> : <UONOStyle />;
}
