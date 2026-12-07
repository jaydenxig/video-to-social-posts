// 用法: faces 图1 图2 ...   每张输出一行: 路径<TAB>最大那张脸的高度占画面比例<TAB>人脸质量分(0-1)
// 用的是 macOS 自带的人脸识别，全在本机算，不联网、不花钱。
import Foundation
import Vision
import AppKit

for p in CommandLine.arguments.dropFirst() {
    var h: Double = 0, q: Double = 0
    if let img = NSImage(contentsOfFile: p), let cg = img.cgImage(forProposedRect: nil, context: nil, hints: nil) {
        let req = VNDetectFaceCaptureQualityRequest()
        try? VNImageRequestHandler(cgImage: cg, options: [:]).perform([req])
        if let faces = req.results, let f = faces.max(by: { $0.boundingBox.height < $1.boundingBox.height }) {
            h = Double(f.boundingBox.height); q = Double(f.faceCaptureQuality ?? 0)
        }
    }
    print("\(p)\t\(h)\t\(q)")
}
