"""Cuts the published model, which averages five networks, into models/net0.onnx to net4.onnx."""
from pathlib import Path

import onnx
from onnx import TensorProto, helper

MODELS = Path(__file__).resolve().parents[1] / "models"
HEADS = {"triad": 73, "bass": 13, "seventh": 4, "ninth": 4, "eleventh": 3, "thirteenth": 3}


def split(path: Path = MODELS / "chords_lvc.onnx") -> list[Path]:
    model = onnx.load(path)
    maker = {out: node for node in model.graph.node for out in node.output}
    paths = []
    for k in range(5):
        # each output is ReduceMean(Concat(Unsqueeze(net 0), ..., Unsqueeze(net 4)))
        source = {h: maker[maker[maker[h].input[0]].input[k]].input[0] for h in HEADS}
        needed, todo = set(), list(source.values())
        while todo:
            node = maker.get(todo.pop())
            if node is not None and node.output[0] not in needed:
                needed.add(node.output[0])
                todo += node.input
        nodes = [n for n in model.graph.node if n.output[0] in needed]
        nodes += [helper.make_node("Identity", [src], [h]) for h, src in source.items()]
        used = {name for n in nodes for name in n.input}
        outputs = [helper.make_tensor_value_info(h, TensorProto.FLOAT, ["frames", d]) for h, d in HEADS.items()]
        graph = helper.make_graph(nodes, f"net{k}", list(model.graph.input), outputs,
                                  [w for w in model.graph.initializer if w.name in used])
        out = helper.make_model(graph, opset_imports=model.opset_import, ir_version=model.ir_version)
        onnx.checker.check_model(out)
        paths.append(path.with_name(f"net{k}.onnx"))
        onnx.save(out, paths[-1])
    return paths


if __name__ == "__main__":
    print(*split(), sep="\n")
