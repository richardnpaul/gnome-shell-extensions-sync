export class Icon {
  gicon: unknown;
  style_class: string;
  constructor(props: { gicon?: unknown; style_class: string }) {
    this.gicon = props.gicon;
    this.style_class = props.style_class;
  }
}

const St = { Icon };
export default St;
